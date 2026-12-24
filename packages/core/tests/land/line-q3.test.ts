import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { describe, expect, test } from "vitest";
import { lineFolder } from "../../src/land/line-shell.ts";
import { inLine } from "../../src/land/line-wrap.ts";
import { RUNNER, writeRunner } from "../../src/land/runner.ts";
import { turnLineWait } from "../../src/land/turn-line.ts";
import { configureRepo } from "../../src/repos/configure.ts";
import { openSession } from "../../src/state/sessions.ts";
import { BUILD, LANDING_BUILD, isThere, lined } from "../support/running.ts";
import { makeTracked } from "../support/tracked.ts";

const OPERATOR = { track: "main", agent: "operator" };

describe("the smaller things of the second fix round", () => {
  test("repo_configure names an open session's worktree that is gone, and does not build its .temp again", async () => {
    const { repo, trees } = await makeTracked();
    const data = trees["data"] ?? "";
    await openSession(repo, { worktree: data, agent: "claude" });
    await rm(data, { recursive: true, force: true });

    const changed = await configureRepo(repo, OPERATOR, { commands: { lines: [BUILD] } });

    expect(changed.runners).toEqual({ written: 0, failed: [{ worktree: data, why: `the worktree ${data} is gone, so its runner was not written` }] });
    expect(await isThere(data)).toBe(false);
  });

  test("the turn's script writes waited on every way out of the wait, before waiting goes", async () => {
    const { repo } = await lined([LANDING_BUILD]);
    const track = repo.config.tracks[0];
    if (track === undefined) throw new Error("no track");

    const lines = turnLineWait(repo, track, 3);
    const rc = lines.indexOf("line_rc=$?");
    const wrote = lines.findIndex((line) => line.includes('"$out/waited'));
    const removed = lines.indexOf('rm -f "$out/waiting"');

    expect([wrote, removed].every((at) => at > rc)).toBe(true);
    expect(removed).toBe(wrote + 1);
    expect(lines[wrote]?.startsWith("printf")).toBe(true);
  });

  test("a runner whose rename fails leaves no temporary file beside it", async () => {
    const { repo, tree } = await lined([BUILD]);
    await rm(join(tree, RUNNER), { force: true });
    await mkdir(join(tree, RUNNER, "in-the-way"), { recursive: true });

    await expect(writeRunner(repo, tree, "data")).rejects.toThrow();

    expect((await readdir(dirname(join(tree, RUNNER)))).filter((name) => name.endsWith(".tmp"))).toEqual([]);
  });

  test("a wrapper whose rename fails leaves no temporary file beside it", async () => {
    const { repo, root } = await lined([BUILD]);
    const dir = lineFolder(root, "build");
    await mkdir(join(dir, "wrap.sh", "in-the-way"), { recursive: true });
    await writeFile(join(dir, "wrap.sh", "in-the-way", "x"), "x\n");

    await expect(inLine(repo, BUILD, { track: "data", kind: "green" }, ["true"])).rejects.toThrow();

    expect((await readdir(dir)).filter((name) => name.endsWith(".tmp"))).toEqual([]);
  });
});
