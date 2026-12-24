import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { RUNNER, writeRunner } from "../../src/land/runner.ts";
import { configureRepo } from "../../src/repos/configure.ts";
import { openSession } from "../../src/state/sessions.ts";
import { openRepo } from "../../src/store/records.ts";
import { holding, isThere, release, startRun, until } from "../support/running.ts";
import { makeTracked } from "../support/tracked.ts";

const OPERATOR = { track: "main", agent: "operator" };
const LIMIT_MS = 60_000;
const LINES = [{ name: "build", places: 1, kinds: ["green", "build"] }];

describe("repo_configure and the runners of the sessions already open", () => {
  test("a session open before the line is named runs in the line once the config names it", async () => {
    const { repo, root, trees } = await makeTracked();
    const data = trees["data"] ?? "";
    const engine = trees["engine"] ?? "";
    for (const [tree, track] of [[data, "data"], [engine, "engine"]] as const) {
      await openSession(repo, { worktree: tree, agent: "claude" });
      await writeRunner(repo, tree, track);
    }

    const changed = await configureRepo(repo, OPERATOR, { commands: { lines: LINES } });
    const holder = startRun(engine, ["green", "--task", "B2:T9 store", "--", ...holding(join(root, "held"), join(root, "go"))]);
    await until(() => isThere(join(root, "held")), "the holder to take the place");
    const waiter = startRun(data, ["green", "--task", "B2:4 manifest", "--", "true"]);
    let ended = false;
    void waiter.done.then(() => (ended = true));
    await until(() => ended || waiter.err().includes("waiting for the build line"), "the open session's run to wait in the line or end");
    const waited = waiter.err().includes("waiting for the build line");
    await release(join(root, "go"));
    await Promise.all([holder.done, waiter.done]);

    expect(waited).toBe(true);
    expect(changed.runners).toEqual({ written: 2 });
    expect(await readFile(join(data, RUNNER), "utf8")).toContain("line_name='build'");
  }, LIMIT_MS);

  test("a runner that cannot be written leaves the change made, and the answer names its worktree", async () => {
    const { repo, trees } = await makeTracked();
    const data = trees["data"] ?? "";
    await openSession(repo, { worktree: data, agent: "claude" });
    await rm(join(data, ".temp", "tally"), { recursive: true, force: true });
    await mkdir(join(data, ".temp"), { recursive: true });
    await writeFile(join(data, ".temp", "tally"), "not a folder\n");

    const changed = await configureRepo(repo, OPERATOR, { commands: { lines: LINES } });

    expect((await openRepo(repo.root)).config.commands.lines).toEqual(LINES);
    expect(changed.runners?.written).toBe(0);
    expect(changed.runners?.failed?.map((one) => one.worktree)).toEqual([data]);
    expect(changed.runners?.failed?.[0]?.why).toMatch(/not a directory|ENOTDIR|EEXIST/);
  });

  test("writes no runner when the change leaves commands alone", async () => {
    const { repo, trees } = await makeTracked();
    await openSession(repo, { worktree: trees["data"] ?? "", agent: "claude" });

    const changed = await configureRepo(repo, OPERATOR, { context: "records" });

    expect(Object.hasOwn(changed, "runners")).toBe(false);
  });
});
