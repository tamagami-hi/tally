import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { BUILD, holding, isThere, linePlaces, lineTickets, lined, release, results, startRun, until, type LiveRun } from "../support/running.ts";

const LIMIT_MS = 60_000;
const TASK = ["--task", "B2:4 manifest"];

async function holdingRun(tree: string, root: string, name: string): Promise<LiveRun> {
  const run = startRun(tree, ["green", ...TASK, "--", ...holding(join(root, `${name}-held`), join(root, `${name}-go`))]);
  await until(() => isThere(join(root, `${name}-held`)), `${name} to hold its place`);
  return run;
}

describe("the runner gives its place back however it ends", () => {
  test("a failing command gives its place back and is recorded as it exited", async () => {
    const { tree, root } = await lined([{ ...BUILD, kinds: ["red"] }]);

    const ran = await startRun(tree, ["red", ...TASK, "--", "sh", "-c", "[ -e ../../tally/lines/build/places/1 ] && exit 3"]).done;

    expect([ran.code, await linePlaces(root), await lineTickets(root)]).toEqual([3, [], []]);
    expect((await results(tree))[0]?.["exit"]).toBe("3\n");
  });

  test.each([["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129]] as const)("%s gives the place back", async (signal, code) => {
    const { tree, root } = await lined([BUILD]);
    const run = await holdingRun(tree, root, "one");

    process.kill(-run.pid, signal);
    await release(join(root, "one-go"));
    const ended = await run.done;

    expect([ended.code, await linePlaces(root), await lineTickets(root)]).toEqual([code, [], []]);
  }, LIMIT_MS);

  test("a holder that was killed frees its place once its beat goes quiet, and the next run takes it", async () => {
    const { tree, other, root } = await lined([BUILD]);
    const killed = await holdingRun(tree, root, "killed");
    const next = startRun(other, ["green", "--task", "B2:T9 store", "--", "true"]);
    await until(() => next.err().includes("waiting for the build line"), "the next run to wait");

    process.kill(killed.pid, "SIGKILL");
    const ended = await next.done;
    await release(join(root, "killed-go"));

    expect(ended.code).toBe(0);
    expect(await lineTickets(root)).toEqual([]);
  }, LIMIT_MS);

  test("a waiter that is interrupted takes its waiting ticket away and runs nothing", async () => {
    const { tree, other, root } = await lined([BUILD]);
    const holder = await holdingRun(tree, root, "holder");
    const waiter = startRun(other, ["green", "--task", "B2:T9 store", "--", "sh", "-c", ": > ../../../ran"]);
    await until(() => waiter.err().includes("waiting for the build line"), "the waiter to wait");

    process.kill(-waiter.pid, "SIGINT");
    const ended = await waiter.done;
    const left = await lineTickets(root);
    await release(join(root, "holder-go"));
    await holder.done;

    expect([ended.code, left.length, await isThere(join(root, "ran")), await results(other)]).toEqual([130, 1, false, []]);
  }, LIMIT_MS);

  test("a waiter at the head that was killed holds nobody up behind it", async () => {
    const { tree, other, root } = await lined([BUILD]);
    const holder = await holdingRun(tree, root, "holder");
    const head = startRun(other, ["green", "--task", "B2:T9 store", "--", "true"]);
    await until(() => head.err().includes("waiting for the build line"), "the head to wait");
    const next = startRun(tree, ["build", ...TASK, "--", "true"]);
    await until(() => next.err().includes("position 2"), "the next to wait behind it");

    process.kill(head.pid, "SIGKILL");
    await until(() => next.err().includes("position 1"), "the next to be the head");
    await release(join(root, "holder-go"));
    const ended = await next.done;
    await holder.done;

    expect(ended.code).toBe(0);
  }, LIMIT_MS);

  test("a line whose folder cannot be made stops the run before its command, exits 2 and names the folder, and records nothing", async () => {
    const { tree, root } = await lined([BUILD]);
    await mkdir(join(root, ".temp", "tally"), { recursive: true });
    await writeFile(join(root, ".temp", "tally", "lines"), "not a folder\n");

    const ran = await startRun(tree, ["green", ...TASK, "--", "sh", "-c", ": > ../../../ran"]).done;

    expect([ran.code, await isThere(join(root, "ran")), await results(tree)]).toEqual([2, false, []]);
    expect(ran.err).toContain(`tally: the build line in ${join(root, ".temp", "tally", "lines", "build")} could not be joined, so the run did not start`);
  });
});
