import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { findMilestone, findTask } from "../../src/ledger/items.ts";
import { landAndRecord, markLanding } from "../../src/land/direct-marker.ts";
import { pickUpCommits } from "../../src/land/pickup.ts";
import { recordLanding } from "../../src/land/record.ts";
import { landTrack, type LandDeps } from "../../src/land/run.ts";
import { Records, type Repo } from "../../src/store/records.ts";
import { sh } from "../support/repo.ts";
import { makeTracked, type Tracked } from "../support/tracked.ts";

const deps: LandDeps = { runTests: async () => undefined, log: () => undefined };

async function trailed(tracked: Tracked): Promise<string> {
  const tree = tracked.trees["data"] ?? "";
  await writeFile(join(tree, "new.rs"), "x\n");
  await sh(tree, ["add", "new.rs"]);
  await sh(tree, ["commit", "-q", "-m", "feat: the manifest", "-m", "Task: B2:5 transcoder"]);
  return sh(tree, ["rev-parse", "--short=7", "HEAD"]);
}

const taskOf = async (repo: Repo, task: string) => findTask(findMilestone(await new Records(repo).readLedger(), "B2"), task);
const markers = async (repo: Repo): Promise<string[]> => (await readdir(join(repo.stateDir, "landing")).catch(() => [])).filter((name) => name.startsWith("direct-"));

describe("a direct landing that records its own target, and the pickup", () => {
  test("a pickup between the landing and its recording records nothing of it, and the commit ends on the target alone", async () => {
    const tracked = await makeTracked();
    const commit = await trailed(tracked);

    const landed = await landTrack(tracked.repo, { track: "data", files: [], withTarget: true }, deps);
    const between = await pickUpCommits(tracked.repo);
    await recordLanding(tracked.repo, landed, { milestone: "B2", task: "4 manifest" });

    expect(between.recorded).toEqual([]);
    expect(await taskOf(tracked.repo, "4 manifest")).toMatchObject({ status: "landed", commit });
    expect(await taskOf(tracked.repo, "5 transcoder")).toMatchObject({ status: "planned" });
  });

  test("lands, records and takes its mark away, so a pickup after it finds the commit known", async () => {
    const tracked = await makeTracked();
    await trailed(tracked);

    const done = await landAndRecord(tracked.repo, { track: "data", files: [] }, deps, { milestone: "B2", task: "4 manifest" });
    const after = await pickUpCommits(tracked.repo);

    expect(done.recording.recorded).toBe(true);
    expect(after.recorded).toEqual([]);
    expect(await markers(tracked.repo)).toEqual([]);
  });

  test("takes its mark away after a recording that failed too", async () => {
    const tracked = await makeTracked();
    await trailed(tracked);

    const done = await landAndRecord(tracked.repo, { track: "data", files: [] }, deps, { milestone: "B2", task: "no such task" });

    expect(done.recording.recorded).toBe(false);
    expect(await markers(tracked.repo)).toEqual([]);
  });

  test("a mark older than the window holds nothing back, and the next landing that marks takes it away", async () => {
    const tracked = await makeTracked();
    const commit = await trailed(tracked);
    await sh(tracked.root, ["merge", "--ff-only", "-q", "track/data"]);
    const long = new Date(Date.now() - 31_000);
    await markLanding(tracked.repo, [commit], long);

    const picked = await pickUpCommits(tracked.repo);
    await markLanding(tracked.repo, ["abc1234"]);

    expect(picked.recorded).toEqual([`B2 '5 transcoder': landed at ${commit}`]);
    expect(await markers(tracked.repo)).toHaveLength(1);
  });

  test("a mark that cannot be written does not fail a landing that has landed, and the log says so", async () => {
    const tracked = await makeTracked();
    const commit = await trailed(tracked);
    await mkdir(tracked.repo.stateDir, { recursive: true });
    await writeFile(join(tracked.repo.stateDir, "landing"), "not a folder");
    const lines: string[] = [];

    const done = await landAndRecord(tracked.repo, { track: "data", files: [] }, { ...deps, log: (line) => lines.push(line) }, { milestone: "B2", task: "4 manifest" });

    expect(done.landed).toMatchObject({ head: commit });
    expect(done.recording.recorded).toBe(true);
    expect(await taskOf(tracked.repo, "4 manifest")).toMatchObject({ status: "landed", commit });
    expect(lines.some((line) => line.startsWith("the landing's mark could not be written, so it landed without one: "))).toBe(true);
  });

  test("a direct landing with no target writes no mark", async () => {
    const tracked = await makeTracked();
    await trailed(tracked);

    await landTrack(tracked.repo, { track: "data", files: [] }, deps);

    expect(await markers(tracked.repo)).toEqual([]);
  });
});
