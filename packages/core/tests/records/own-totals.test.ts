import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { recordEvidence } from "../../src/records/evidence.ts";
import { runEvidence } from "../../src/records/run.ts";
import { summarize } from "../../src/records/totals.ts";
import { configSchema } from "../../src/schema/config.ts";
import { openSession } from "../../src/state/sessions.ts";
import { Records, type Repo } from "../../src/store/records.ts";
import { makeTracked, trackedConfig } from "../support/tracked.ts";

const SHELL_TOTALS = [{ passed: "^passed (\\d+)$", failed: "^failed (\\d+)$" }];
const SHELL_OUTPUT = "FAIL: the release has no notes\nFAIL: the branch is not main\npassed 7\nfailed 2\n";

const withTotals = (repo: Repo, totals: unknown): Repo => ({ ...repo, config: { ...repo.config, commands: { ...repo.config.commands, totals: totals as never } } });

const configWith = (totals: unknown) => configSchema.safeParse({ ...trackedConfig, commands: { ...trackedConfig.commands, totals } });

describe("a repository's own summary lines", () => {
  test("a red whose output prints its passed and failed counts on lines of their own is filed red with the counts", async () => {
    const { repo, trees } = await makeTracked();
    const ledger = await new Records(repo).readLedger();
    const data = await openSession(repo, { worktree: trees["data"]!, track: "data", agent: "a" });
    await writeFile(join(trees["data"]!, "red.log"), SHELL_OUTPUT);
    const run = { milestone: "B2", task: "4 manifest", kind: "red" as const, command: ["sh", "verify"], cwd: trees["data"]!, started: "", seconds: 1, exit: 1, logPath: "red.log" };

    const counted = await recordEvidence(withTotals(repo, SHELL_TOTALS), data, ledger, run);
    const plain = await recordEvidence(repo, data, ledger, run);

    expect(counted.record).toMatchObject({ kind: "red", summary: { passed: 7, failed: 2, ignored: 0 } });
    expect(counted.notice).toBeUndefined();
    expect(plain.record.kind).toBe("other");
  });

  test("a run made by evidence_run is counted by them too", async () => {
    const { repo, trees } = await makeTracked();
    const ledger = await new Records(repo).readLedger();
    const data = await openSession(repo, { worktree: trees["data"]!, track: "data", agent: "a" });

    const ran = await runEvidence(withTotals(repo, SHELL_TOTALS), data, ledger, { milestone: "B2", task: "4 manifest", kind: "red", command: ["sh", "-c", "printf 'passed 1\\nfailed 3\\n'; exit 1"] });

    expect(ran.record).toMatchObject({ kind: "red", summary: { passed: 1, failed: 3, ignored: 0 } });
  });

  test("are applied line by line after the three built-in forms, and what they count is added up", () => {
    const totals = [{ failed: "^failed (\\d+)$", ignored: "^skipped (\\d+)$" }, { failed: "^also (\\d+) broke$" }];
    const output = "      Tests  1 failed | 4 passed (5)\nfailed 2\nskipped 3\nalso 5 broke\nfailed many\nfailed 1\n";

    expect(summarize(output, totals)).toEqual({ passed: 4, failed: 9, ignored: 3 });
    expect(summarize("nothing counted here\n", totals)).toBeUndefined();
    expect(summarize(output)).toEqual({ passed: 4, failed: 1, ignored: 0 });
  });
});

describe("commands.totals in the config", () => {
  test("is taken with at most eight entries, each with failed and optionally passed and ignored", () => {
    const parsed = configWith([{ failed: "^failed (\\d+)$", passed: "^passed (\\d+)$", ignored: "^skipped (\\d+)$" }]);

    expect(parsed.success).toBe(true);
    expect(configWith(Array.from({ length: 9 }, () => ({ failed: "^failed (\\d+)$" }))).success).toBe(false);
    expect(configWith([{ passed: "^passed (\\d+)$" }]).success).toBe(false);
    expect(configSchema.parse(trackedConfig).commands.totals).toBeUndefined();
  });

  test("refuses a pattern that does not compile, that has no group or more than one, or that is over 200 characters", () => {
    const issue = (failed: string): string => (configWith([{ failed }]).error?.issues.map((one) => one.message) ?? []).join("; ");

    expect(issue("^failed (\\d+$")).toContain("does not compile");
    expect(issue("^failed \\d+$")).toContain("exactly one group");
    expect(issue("^(failed) (\\d+)$")).toContain("exactly one group");
    expect(issue(`^${"x".repeat(200)}(\\d+)$`)).toMatch(/200/);
    expect(issue("^failed (?:a )?(\\d+)$")).toBe("");
  });
});
