import { readFile } from "node:fs/promises";
import { describe, expect, test } from "vitest";
import { findMilestone, findTask } from "../../src/ledger/items.ts";
import { other } from "../../src/ledger/ops.ts";
import { recordUnseen } from "../../src/land/record.ts";
import { resolveOnMain } from "../../src/git/refs.ts";
import { Records } from "../../src/store/records.ts";
import { sh } from "../support/repo.ts";
import { makeTracked, type Tracked } from "../support/tracked.ts";

async function onMain(tracked: Tracked, subject: string): Promise<string> {
  await sh(tracked.root, ["commit", "-q", "--allow-empty", "-m", subject]);
  return sh(tracked.root, ["rev-parse", "--short=7", "HEAD"]);
}

const taskOf = async (tracked: Tracked, task: string) => findTask(findMilestone(await new Records(tracked.repo).readLedger(), "B2"), task);

describe("recording a task from commits no record names yet", () => {
  test("lands the task at the newest commit with the others in also, and says no earlier commit was kept", async () => {
    const tracked = await makeTracked();
    const first = await onMain(tracked, "feat: first");
    const second = await onMain(tracked, "feat: second");

    const done = await recordUnseen(tracked.repo, { milestone: "B2", task: "4 manifest", commit: second, also: [first] }, new Set());

    expect(done?.message).toBe(`B2 '4 manifest': landed at ${second}`);
    expect(done?.commits).toEqual([first, second]);
    expect(await taskOf(tracked, "4 manifest")).toMatchObject({ status: "landed", commit: second, also: [first] });
  });

  test("a commit another record took meanwhile is left alone, and the ledger is not written", async () => {
    const tracked = await makeTracked();
    const commit = await onMain(tracked, "feat: taken");
    const records = new Records(tracked.repo);
    await records.update((ledger) => other(ledger, { commit, note: "by hand" }, resolveOnMain(tracked.root, "main")));
    const before = await readFile(records.ledgerPath, "utf8");

    const done = await recordUnseen(tracked.repo, { milestone: "B2", task: "4 manifest", commit }, new Set());

    expect(done).toBeUndefined();
    expect(await readFile(records.ledgerPath, "utf8")).toBe(before);
  });

  test("only the commits others took are dropped, and a commit the caller recorded itself still counts", async () => {
    const tracked = await makeTracked();
    const first = await onMain(tracked, "feat: first");
    const second = await onMain(tracked, "feat: second");
    const own = new Set((await recordUnseen(tracked.repo, { milestone: "B2", task: "4 manifest", commit: first }, new Set()))?.commits);
    const records = new Records(tracked.repo);
    await records.update((ledger) => other(ledger, { commit: second, note: "by hand" }, resolveOnMain(tracked.root, "main")));

    const both = await recordUnseen(tracked.repo, { milestone: "B2", task: "5 transcoder", commit: second, also: [first] }, own);

    expect(both?.message).toBe(`B2 '5 transcoder': landed at ${first}`);
    expect(await taskOf(tracked, "5 transcoder")).toMatchObject({ commit: first, also: [] });
  });
});
