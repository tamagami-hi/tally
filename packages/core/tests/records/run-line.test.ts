import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { describe, expect, test } from "vitest";
import { lineFolder } from "../../src/land/line-shell.ts";
import { listEvidence } from "../../src/records/evidence.ts";
import { ownSeconds, runEvidence } from "../../src/records/run.ts";
import { openSession } from "../../src/state/sessions.ts";
import { Records } from "../../src/store/records.ts";
import { FAST, nowSeconds } from "../support/line-sh.ts";
import { BUILD, holding, isThere, lineTickets, lined, release, startRun, until, type Lined, type LiveRun } from "../support/running.ts";

const LIMIT_MS = 60_000;
const WHOLE_SECOND_MS = 1000;

async function held(tracked: Lined): Promise<LiveRun> {
  const run = startRun(tracked.tree, ["green", "--task", "B2:4 manifest", "--", ...holding(join(tracked.root, "held"), join(tracked.root, "go"))]);
  await until(() => isThere(join(tracked.root, "held")), "the holder to take the place");
  return run;
}

const ticketKinds = async (root: string): Promise<string[]> => Promise.all((await lineTickets(root)).map((ticket) => readFile(join(lineFolder(root, "build"), "tickets", ticket, "kind"), "utf8")));

describe("evidence_run and the build line", () => {
  test("a kind a line names waits for a place, and the record keeps waited apart from its own seconds, with no word of the line in its log", async () => {
    const tracked = await lined([BUILD]);
    const holder = await held(tracked);
    const session = await openSession(tracked.repo, { worktree: tracked.other, agent: "claude" });
    const ledger = await new Records(tracked.repo).readLedger();

    const called = new Date(Date.now() - 60_000);
    const before = Date.now();
    const running = runEvidence(tracked.repo, session, ledger, { milestone: "B2", task: "T9 store", kind: "green", command: ["sh", "-c", "echo ran"], lineTiming: FAST }, called);
    await until(async () => (await lineTickets(tracked.root)).length === 2, "the run to join the line");
    const kinds = await ticketKinds(tracked.root);
    const joinedAt = Number((await lineTickets(tracked.root))[1]?.split("-")[1]);
    await until(() => nowSeconds() >= joinedAt + 2, "two seconds in the line");
    await release(join(tracked.root, "go"));
    const kept = await running;
    await holder.done;

    expect(kinds).toEqual(["green\n", "green\n"]);
    expect(kept.recorded).toBe(true);
    expect(kept.record.waited).toBeGreaterThanOrEqual(2);
    expect(kept.record.seconds).toBeLessThan(kept.record.waited ?? 0);
    expect(Date.parse(kept.record.started)).toBeGreaterThanOrEqual(before + (kept.record.waited ?? 0) * 1000);
    expect(Date.parse(kept.record.started)).toBeLessThanOrEqual(Date.now() + WHOLE_SECOND_MS);
    expect(String(kept.record.seconds)).toMatch(/^\d+(\.\d{1,3})?$/);
    expect(await readFile(kept.logPath, "utf8")).toBe("ran\n");
    expect(await isThere(`${kept.logPath}.waited`)).toBe(false);
    expect(await lineTickets(tracked.root)).toEqual([]);
  }, LIMIT_MS);

  test("a kind no line names runs at once while the line is full, and its record has no waited", async () => {
    const tracked = await lined([BUILD]);
    const holder = await held(tracked);
    const session = await openSession(tracked.repo, { worktree: tracked.other, agent: "claude" });

    const kept = await runEvidence(tracked.repo, session, await new Records(tracked.repo).readLedger(), { milestone: "B2", task: "T9 store", kind: "fmt", command: ["true"] });
    await release(join(tracked.root, "go"));
    await holder.done;

    expect(kept.recorded).toBe(true);
    expect("waited" in kept.record).toBe(false);
  }, LIMIT_MS);

  test("a line that cannot be joined records nothing and says so", async () => {
    const tracked = await lined([BUILD]);
    await mkdir(join(tracked.root, ".temp", "tally"), { recursive: true });
    await writeFile(join(tracked.root, ".temp", "tally", "lines"), "not a folder\n");
    const session = await openSession(tracked.repo, { worktree: tracked.other, agent: "claude" });

    const refused = runEvidence(tracked.repo, session, await new Records(tracked.repo).readLedger(), { milestone: "B2", task: "T9 store", kind: "green", command: ["true"] });

    await expect(refused).rejects.toThrow(`the build line's folder ${lineFolder(tracked.root, "build")} could not be written: `);
    expect(await listEvidence(tracked.repo, "B2", "T9 store")).toEqual([]);
  });

  test("a call given up while it waits leaves the line: no ticket, no run, no record, and the holder untouched", async () => {
    const tracked = await lined([BUILD]);
    const holder = await held(tracked);
    const session = await openSession(tracked.repo, { worktree: tracked.other, agent: "claude" });
    const ledger = await new Records(tracked.repo).readLedger();
    const giving = new AbortController();

    const running = runEvidence(tracked.repo, session, ledger, { milestone: "B2", task: "T9 store", kind: "green", command: ["sh", "-c", ": > ../../../ran"], lineTiming: FAST }, new Date(), giving.signal);
    await until(async () => (await lineTickets(tracked.root)).length === 2, "the run to join the line");
    const [own] = await lineTickets(tracked.root);
    giving.abort();
    const outcome = await Promise.race([running.then(() => "recorded", (error: unknown) => String(error)), delay(15_000).then(() => "still waiting after the call was given up")]);
    const left = await lineTickets(tracked.root);
    const place = await readFile(join(lineFolder(tracked.root, "build"), "places", "1"), "utf8").catch(() => "");
    await release(join(tracked.root, "go"));
    await Promise.all([holder.done, running.catch(() => undefined)]);

    expect(outcome).toContain("the call was given up while it waited in the build line, so nothing ran and nothing is recorded");
    expect([left, place.trim().split(" ")[1], await isThere(join(tracked.root, "ran"))]).toEqual([[own], own, false]);
    expect(await listEvidence(tracked.repo, "B2", "T9 store")).toEqual([]);
  }, LIMIT_MS);
});


describe("a waited run's own seconds", () => {
  test("are its time less its wait, counted in milliseconds, with the three decimals of a run that did not wait", () => {
    expect([ownSeconds(4087, 2), ownSeconds(4087, 0), ownSeconds(1500, 2)]).toEqual([2.087, 4.087, 0]);
  });
});
