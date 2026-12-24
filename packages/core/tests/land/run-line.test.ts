import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { lineFolder } from "../../src/land/line-shell.ts";
import { writeRunner } from "../../src/land/runner.ts";
import { landTrack } from "../../src/land/run.ts";
import { FAST } from "../support/line-sh.ts";
import { commitOn, edit, landingFixture } from "../support/landing.ts";
import { LANDING_BUILD, holding, isThere, linePlaces, lineTickets, release, startRun, until, withLines } from "../support/running.ts";

const LIMIT_MS = 60_000;

async function fixture(script = "true", landing: Parameters<typeof landingFixture>[1] = {}) {
  const f = await landingFixture(script, landing);
  const repo = withLines(f.repo, [LANDING_BUILD]);
  await writeRunner(repo, f.root, "main", { timing: FAST });
  await edit(f.tree, "src/a.rs");
  return { ...f, repo, deps: { ...f.deps, lineTiming: FAST } };
}

const ticketField = (root: string, ticket: string | undefined, name: string): Promise<string> => readFile(join(lineFolder(root, "build"), "tickets", ticket ?? "", name), "utf8");

describe("the direct landing and the build line", () => {
  test("its checks wait for a place in the landing's line, as a run of kind landing, and give it back", async () => {
    const f = await fixture();
    const holder = startRun(f.root, ["green", "--task", "B2:4 manifest", "--", ...holding(join(f.root, ".temp", "held"), join(f.root, ".temp", "go"))]);
    await until(() => isThere(join(f.root, ".temp", "held")), "the holder to take the place");

    let landed = false;
    const landing = landTrack(f.repo, { track: "data", files: ["src/a.rs"], messageFile: f.message }, f.deps).then((done) => {
      landed = true;
      return done;
    });
    await until(async () => (await lineTickets(f.root)).length === 2, "the landing to join the line");
    const waiter = (await lineTickets(f.root))[1];
    const who = [await ticketField(f.root, waiter, "track"), await ticketField(f.root, waiter, "kind")];
    const early = landed;
    await release(join(f.root, ".temp", "go"));
    const done = await landing;
    await holder.done;

    expect([early, who]).toEqual([false, ["data\n", "landing\n"]]);
    expect(done.commits).toHaveLength(1);
    expect([await linePlaces(f.root), await lineTickets(f.root)]).toEqual([[], []]);
  }, LIMIT_MS);

  test("a check that fails in the line is named by its own command, not the line's wrapper", async () => {
    const f = await fixture("exit 1");

    const failed = await landTrack(f.repo, { track: "data", files: ["src/a.rs"], messageFile: f.message }, f.deps).then(() => "", (error: unknown) => String(error));

    expect(failed).toMatch(/the task failed: sh -c git log -1 .* failed in /);
    expect(failed).not.toContain("wrap.sh");
  }, LIMIT_MS);

  test("with a line that names landing and no commands.landing, it tests in the worktree as before, ignored files and all, and takes a place", async () => {
    const f = await fixture("test -f deps/needed", null);
    await mkdir(join(f.tree, "deps"), { recursive: true });
    await writeFile(join(f.tree, "deps", "needed"), "an ignored dependency\n");
    for (const name of ["a", "two", "three"]) await commitOn(f.tree, `src/${name}.rs`, `feat(data): ${name}`);
    const holder = startRun(f.root, ["green", "--task", "B2:4 manifest", "--", ...holding(join(f.root, ".temp", "held"), join(f.root, ".temp", "go"))]);
    await until(() => isThere(join(f.root, ".temp", "held")), "the holder to take the place");

    const landing = landTrack(f.repo, { track: "data", files: [] }, f.deps);
    await until(async () => (await lineTickets(f.root)).length === 2, "the landing to join the line");
    const kind = await ticketField(f.root, (await lineTickets(f.root))[1], "kind");
    await release(join(f.root, ".temp", "go"));
    const done = await landing;
    await holder.done;

    expect([kind, done.commits.length]).toEqual(["landing\n", 3]);
  }, LIMIT_MS);
});

