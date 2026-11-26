import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { listEvidence, recordEvidence } from "../../src/records/evidence.ts";
import { importEvidence } from "../../src/records/import-evidence.ts";
import { runEvidence } from "../../src/records/run.ts";
import { OWN_TOTALS_STOPPED, summarize, totalsOf } from "../../src/records/totals.ts";
import { openSession } from "../../src/state/sessions.ts";
import { Records, type Repo } from "../../src/store/records.ts";
import { makeTracked } from "../support/tracked.ts";

const RUNAWAY = [{ failed: "^(?:a+)+(\\d+)$" }];
const RUNAWAY_LINE = `${"a".repeat(45)}!`;
const PLAIN = [{ failed: "(\\d+) failed" }];
const SHORT = { timeout: 5_000 };

const withTotals = (repo: Repo, totals: unknown): Repo => ({ ...repo, config: { ...repo.config, commands: { ...repo.config.commands, totals: totals as never } } });

async function session() {
  const { repo, trees } = await makeTracked();
  const tree = trees["data"]!;
  const data = await openSession(repo, { worktree: tree, track: "data", agent: "a" });
  return { repo, tree, data, ledger: await new Records(repo).readLedger() };
}

describe("a repository's own summary lines, bounded", () => {
  test("a runaway pattern is stopped within 2 s, and the run is recorded with a notice that says so", SHORT, async () => {
    const { repo, tree, data, ledger } = await session();
    await writeFile(join(tree, "green.log"), `${RUNAWAY_LINE}\n`);
    const started = Date.now();

    const said = totalsOf(`${RUNAWAY_LINE}\n`, RUNAWAY);
    const tookMs = Date.now() - started;
    const kept = await recordEvidence(withTotals(repo, RUNAWAY), data, ledger, { milestone: "B2", task: "4 manifest", kind: "green", command: ["true"], cwd: tree, started: "", seconds: 0, exit: 0, logPath: "green.log" });

    expect(tookMs).toBeLessThan(2_000);
    expect(said).toEqual({ stopped: OWN_TOTALS_STOPPED });
    expect(OWN_TOTALS_STOPPED).toBe("the config's commands.totals patterns were stopped after 500 ms on this output and counted nothing");
    expect(kept.record).toMatchObject({ kind: "green", note: OWN_TOTALS_STOPPED });
    expect(kept.notice).toBe(OWN_TOTALS_STOPPED);
  });

  test("a line longer than 2,000 characters is passed over, so an ordinary pattern reads the short line after it within 1 s", SHORT, () => {
    const started = Date.now();

    const summary = summarize(`${"1".repeat(200_000)}\n3 failed\n`, PLAIN);

    expect(Date.now() - started).toBeLessThan(1_000);
    expect(summary).toEqual({ passed: 0, failed: 3, ignored: 0 });
  });

  test("a built-in form's totals are read when the own patterns were stopped", SHORT, () => {
    const said = totalsOf(`      Tests  2 failed | 5 passed (7)\n${RUNAWAY_LINE}\n`, RUNAWAY);

    expect(said).toEqual({ summary: { passed: 5, failed: 2, ignored: 0 }, stopped: OWN_TOTALS_STOPPED });
  });

  test("a red that shows no failed test once its patterns were stopped is filed other, its notice holding both sentences", SHORT, async () => {
    const { repo, tree, data, ledger } = await session();
    await writeFile(join(tree, "red.log"), `${RUNAWAY_LINE}\nfailed 2\n`);

    const kept = await recordEvidence(withTotals(repo, [...RUNAWAY, { failed: "^failed (\\d+)$" }]), data, ledger, { milestone: "B2", task: "4 manifest", kind: "red", command: ["x"], cwd: tree, started: "", seconds: 0, exit: 1, logPath: "red.log" });

    expect(kept.record.kind).toBe("other");
    expect(kept.notice).toContain(OWN_TOTALS_STOPPED);
    expect(kept.notice).toContain("recorded as other, not red");
    expect(kept.record.note).toContain(OWN_TOTALS_STOPPED);
  });

  test("evidence_run's path and tally import evidence say so too", SHORT, async () => {
    const { repo, tree, data, ledger } = await session();
    const bounded = withTotals(repo, RUNAWAY);
    const dir = join(tree, ".temp", "data", "B2", "runaway");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "green.json"), JSON.stringify({ command: ["sh"], cwd: tree, started: 1793712038, seconds: 1, exit: 0 }));
    await writeFile(join(dir, "green.log"), `${RUNAWAY_LINE}\n`);

    const ran = await runEvidence(bounded, data, ledger, { milestone: "B2", task: "4 manifest", kind: "green", command: ["sh", "-c", `echo '${RUNAWAY_LINE}'`] });
    await importEvidence(bounded, dir, { milestone: "B2", task: "4 manifest" });
    const imported = (await listEvidence(repo, "B2", "4 manifest")).find((record) => record.agent === "import");

    expect(ran.notice).toBe(OWN_TOTALS_STOPPED);
    expect(ran.record.note).toBe(OWN_TOTALS_STOPPED);
    expect(imported?.note).toContain(OWN_TOTALS_STOPPED);
  });

  test("a pattern that fails for another reason than the time is not swallowed", () => {
    expect(() => totalsOf("failed 1\n", [{ failed: "(" }])).toThrow(SyntaxError);
  });
});
