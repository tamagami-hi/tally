import { describe, expect, test } from "vitest";
import { contextPack } from "../../src/context/pack.ts";
import { placePart } from "../../src/ledger/deferred.ts";
import { notPlanned, withoutTaskList } from "../../src/ledger/items.ts";
import { land, wait } from "../../src/ledger/ops.ts";
import { remove } from "../../src/ledger/remove.ts";
import { recordEvidence } from "../../src/records/evidence.ts";
import { recordReview } from "../../src/records/reviews.ts";
import { assertStillPlanned } from "../../src/records/still-planned.ts";
import type { Milestone } from "../../src/schema/ledger.ts";
import { claimTask } from "../../src/state/claims.ts";
import { openSession } from "../../src/state/sessions.ts";
import { Records } from "../../src/store/records.ts";
import { makeTracked } from "../support/tracked.ts";

const TASKS = "'4 manifest', '5 transcoder', 'T9 store', 'done'";
const GUESSED = `'5' is not planned in B2; did you mean '5 transcoder'? Its tasks: ${TASKS}`;

const milestone = (ids: string[]): Milestone => ({ id: "M2", stage: "B", name: "m", track: "web", weight: 1, tasks: ids.map((id) => ({ id, track: "web", status: "planned" as const, also: [] })) });

describe("a task that is not planned", () => {
  test("is answered with the milestone's tasks, and the one that begins as asked when exactly one does", () => {
    expect(notPlanned(milestone(["1 the reader", "5 the fix", "6 the docs"]), "5")).toBe("'5' is not planned in M2; did you mean '5 the fix'? Its tasks: '1 the reader', '5 the fix', '6 the docs'");
    expect(notPlanned(milestone(["5 the fix", "50 the other"]), "5")).toBe("'5' is not planned in M2; its tasks: '5 the fix', '50 the other'");
    expect(notPlanned(milestone(["1 the reader"]), "9")).toBe("'9' is not planned in M2; its tasks: '1 the reader'");
    expect(notPlanned(milestone([]), "9")).toBe("'9' is not planned in M2; it has no tasks");
  });

  test("names at most twenty tasks, and how many more", () => {
    const ids = Array.from({ length: 23 }, (_, n) => `t${String(n).padStart(2, "0")}`);

    expect(notPlanned(milestone(ids), "x")).toMatch(/; its tasks: 't00', .*'t19' and 3 more$/);
  });

  test("says the same from every lookup of a task by its id", async () => {
    const { repo, trees } = await makeTracked();
    const ledger = await new Records(repo).readLedger();
    const data = await openSession(repo, { worktree: trees["data"]!, agent: "claude" });
    const run = { milestone: "B2", task: "5", kind: "green" as const, command: ["true"], cwd: ".", started: "", seconds: 0, exit: 0 };

    await expect(claimTask(repo, data, ledger, "B2", "5")).rejects.toThrow(GUESSED);
    await expect(recordReview(repo, data, { milestone: "B2", task: "5", commit: "HEAD", reviewer: "r", verdict: "land", blocking: 0, summary: "s" })).rejects.toThrow(GUESSED);
    await expect(recordEvidence(repo, data, ledger, run)).rejects.toThrow(GUESSED);
    await expect(contextPack(repo, { level: "task", milestone: "B2", task: "5" })).rejects.toThrow(GUESSED);
    await expect(assertStillPlanned(repo, "B2", "5")).rejects.toThrow(GUESSED);
    expect(() => wait(ledger, { milestone: "B2", task: "5", what: "x" })).toThrow(GUESSED);
    expect(() => remove(ledger, { milestone: "B2", task: "5", why: "x" })).toThrow(GUESSED);
  });

  test("keeps what a lookup adds after the sentence, and plans a new task as before", async () => {
    const { repo } = await makeTracked();
    const ledger = await new Records(repo).readLedger();
    const resolve = async (commit: string): Promise<string> => commit;

    expect(() => placePart(ledger, { milestone: "B2", task: "5", part: 1, to: "B2:done" })).toThrow(`${GUESSED}; deferred_list shows the parts there are`);
    await expect(land(ledger, { milestone: "B2", task: "5", commit: "abc1234" }, resolve)).rejects.toThrow(`${GUESSED}; give add: true to add it as a new task`);
    await expect(land(ledger, { milestone: "B2", task: "5", commit: "abc1234", add: true }, resolve)).rejects.toThrow(`${GUESSED}; give --track`);
    const planned = await land(ledger, { milestone: "B2", task: "5", commit: "abc1234", track: "data", add: true }, resolve);
    expect(planned.ledger.milestones[0]?.tasks.map((task) => task.id)).toContain("5");
  });
});

describe("a refused run's reason", () => {
  test("is the same while the task is still not planned, whatever the milestone's tasks became, and as an older build wrote it", () => {
    const before = "'9' is not planned in M2";
    const now = notPlanned(milestone(["1 the reader", "9 the fix"]), "9");

    expect(withoutTaskList(now)).toBe(before);
    expect(withoutTaskList(notPlanned(milestone([]), "9"))).toBe(before);
    expect(withoutTaskList("the commit abc1234 is not on main")).toBe("the commit abc1234 is not on main");
  });
});
