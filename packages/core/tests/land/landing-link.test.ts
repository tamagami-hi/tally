import { mkdir, readFile, readlink, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { joinQueue, queueFile, ticketView } from "../../src/land/queue.ts";
import { landTrack } from "../../src/land/run.ts";
import { advance } from "../../src/land/turn.ts";
import type { Repo } from "../../src/store/records.ts";
import { commitOn, edit, landingFixture } from "../support/landing.ts";
import { landing, ready, runHead } from "../support/queue.ts";
import { sh } from "../support/repo.ts";

const NEITHER = "the landing links deps for its checks, and neither the worktree nor the main checkout has one: install it in either, then land again";
const FROM_MAIN = "linked deps from the main checkout: the worktree has none";

const linking = (repo: Repo): Repo => ({ ...repo, config: { ...repo.config, commands: { ...repo.config.commands, landing: { link: ["deps"] } } } });

async function tool(folder: string, text: string): Promise<void> {
  await mkdir(join(folder, "deps"), { recursive: true });
  await writeFile(join(folder, "deps", "tool"), text);
}

const turnLog = (root: string, ticket: string): string => join(root, ".temp", "tally", "logs", "data", `land-${ticket}-1.log`);

describe("a landing through the queue links what the worktree lacks", () => {
  test("a worktree without the folder passes its checks against the main checkout's copy, and the log says so once", async () => {
    const q = await ready("cat deps/tool");
    const repo = linking(q.repo);
    await tool(q.root, "the main checkout's\n");
    await commitOn(q.tree, "src/one.rs", "feat: one");
    await edit(q.tree, "src/a.rs");

    const ticket = await joinQueue(repo, q.session, landing(["src/a.rs"]));
    await advance(repo);
    expect(await runHead(repo)).toBe(0);
    await advance(repo);

    expect((await ticketView(repo, ticket.id)).state).toBe("landed");
    const log = await readFile(turnLog(q.root, ticket.id), "utf8");
    expect(log).toContain("the main checkout's");
    expect(log.split("\n").filter((line) => line === FROM_MAIN)).toHaveLength(1);
  });

  test("with neither copy the join refuses and no ticket is made", async () => {
    const q = await ready();
    const repo = linking(q.repo);
    await edit(q.tree, "src/a.rs");

    await expect(joinQueue(repo, q.session, landing(["src/a.rs"]))).rejects.toThrow(NEITHER);

    expect((await queueFile(repo).read()).tickets).toEqual([]);
    expect(await sh(q.tree, ["status", "--porcelain"])).toBe("?? src/a.rs");
  });

  test("the worktree's own copy still wins over the main checkout's", async () => {
    const q = await ready("cat deps/tool");
    const repo = linking(q.repo);
    await tool(q.root, "the main checkout's\n");
    await tool(q.tree, "the worktree's\n");
    await edit(q.tree, "src/a.rs");

    const ticket = await joinQueue(repo, q.session, landing(["src/a.rs"]));
    await advance(repo);
    expect(await runHead(repo)).toBe(0);

    expect(await readlink(join(q.checkout, "deps"))).toBe(join(q.tree, "deps"));
    const log = await readFile(turnLog(q.root, ticket.id), "utf8");
    expect(log).toContain("the worktree's");
    expect(log).not.toContain(FROM_MAIN);
  });

  test("a folder that went away after the join fails the turn's checks in the same words", async () => {
    const q = await ready("cat deps/tool");
    const repo = linking(q.repo);
    await tool(q.root, "the main checkout's\n");
    await edit(q.tree, "src/a.rs");
    const ticket = await joinQueue(repo, q.session, landing(["src/a.rs"]));
    await advance(repo);

    await rm(join(q.root, "deps"), { recursive: true });
    expect(await runHead(repo)).toBe(1);
    await advance(repo);

    expect((await ticketView(repo, ticket.id)).state).toBe("failed");
    expect(await readFile(turnLog(q.root, ticket.id), "utf8")).toContain(NEITHER);
  });
});

describe("the direct landing links what the worktree lacks by the same rule", () => {
  test("it lands against the main checkout's copy and logs the line", async () => {
    const f = await landingFixture("cat deps/tool", { link: ["deps"] });
    await tool(f.root, "the main checkout's\n");
    await edit(f.tree, "src/new.rs");
    const lines: string[] = [];

    await landTrack(f.repo, { track: "data", files: ["src/new.rs"], messageFile: f.message }, { ...f.deps, log: (line) => lines.push(line) });

    expect(await readlink(join(f.checkout, "deps"))).toBe(join(f.root, "deps"));
    expect(lines).toContain(FROM_MAIN);
    expect(await f.main()).toBe(await f.head());
  });

  test("with neither copy it is refused before anything is committed", async () => {
    const f = await landingFixture("true", { link: ["deps"] });
    await edit(f.tree, "src/new.rs");
    const before = await f.head();

    await expect(landTrack(f.repo, { track: "data", files: ["src/new.rs"], messageFile: f.message }, f.deps)).rejects.toThrow(NEITHER);

    expect(await f.head()).toBe(before);
    expect(await sh(f.tree, ["status", "--porcelain"])).toBe("?? src/new.rs");
  });
});
