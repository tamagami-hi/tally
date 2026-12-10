import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { joinQueue, ticketView } from "../../src/land/queue.ts";
import { advance } from "../../src/land/turn.ts";
import type { Repo } from "../../src/store/records.ts";
import { commitOn } from "../support/landing.ts";
import { ready, runHead } from "../support/queue.ts";
import { sh } from "../support/repo.ts";

const REBASE = "if main already holds those changes, rebase the branch onto main";

const limited = (repo: Repo, paths: string[]): Repo => ({ ...repo, config: { ...repo.config, tracks: repo.config.tracks.map((track) => (track.name === "data" ? { ...track, paths } : track)) } });

async function onMain(root: string, file: string, subject: string): Promise<string> {
  await writeFile(join(root, file), "main\n");
  await sh(root, ["add", "--", file]);
  await sh(root, ["commit", "-q", "-m", subject]);
  return sh(root, ["rev-parse", "HEAD"]);
}

async function landed(repo: Repo, ticket: string): Promise<string> {
  await advance(repo);
  expect(await runHead(repo)).toBe(0);
  await advance(repo);
  return (await ticketView(repo, ticket)).state;
}

const subjects = async (root: string): Promise<string[]> => (await sh(root, ["log", "--format=%s", "main"])).split("\n");

describe("what a branch brings, at the join", () => {
  test("a branch that cherry-picked a commit of main joins the queue and lands its own commit", async () => {
    const q = await ready();
    const repo = limited(q.repo, ["web"]);
    await commitOn(q.tree, "web/a.ts", "feat: a");
    const picked = await onMain(q.root, "src/main-side.rs", "feat: on main, outside web");
    await sh(q.tree, ["cherry-pick", picked]);
    await commitOn(q.tree, "web/b.ts", "feat: b");
    expect(await sh(q.tree, ["rev-parse", "HEAD~1"])).not.toBe(picked);

    const ticket = await joinQueue(repo, q.session, { files: [] });

    expect(await landed(repo, ticket.id)).toBe("landed");
    expect((await subjects(q.root)).filter((subject) => subject === "feat: on main, outside web")).toHaveLength(1);
    expect((await subjects(q.root))[0]).toBe("feat: b");
  });

  test("a branch cut from another track's branch joins and lands only its own commits once that track landed with new hashes", async () => {
    const q = await ready();
    const repo = limited(q.repo, ["web"]);
    await commitOn(q.engine.tree, "lib/e.rs", "feat: e");
    await sh(q.tree, ["reset", "-q", "--hard", "track/engine"]);
    await commitOn(q.tree, "web/d.ts", "feat: d");
    await onMain(q.root, "src/m.rs", "feat: m");
    const first = await joinQueue(repo, q.engine.session, { files: [] });
    expect(await landed(repo, first.id)).toBe("landed");

    const ticket = await joinQueue(repo, q.session, { files: [] });

    expect(await landed(repo, ticket.id)).toBe("landed");
    expect((await subjects(q.root)).slice(0, 3)).toEqual(["feat: d", "feat: e", "feat: m"]);
  });

  test("a file added and removed again on the branch does not refuse", async () => {
    const q = await ready();
    const repo = limited(q.repo, ["web"]);
    await commitOn(q.tree, "lib/x.rs", "chore: a try outside web");
    await sh(q.tree, ["rm", "-q", "lib/x.rs"]);
    await sh(q.tree, ["commit", "-q", "-m", "chore: the try undone"]);
    await commitOn(q.tree, "web/y.ts", "feat: y");

    expect((await joinQueue(repo, q.session, { files: [] })).state).toBe("queued");
  });

  test("a real commit outside the paths is still refused, and the refusal says to rebase where main already holds such changes", async () => {
    const q = await ready();
    const repo = limited(q.repo, ["web"]);
    await commitOn(q.tree, "lib/z.rs", "feat: z outside web");

    await expect(joinQueue(repo, q.session, { files: [] })).rejects.toThrow(`already committed on track/data: lib/z.rs; track_edit with addPaths widens a track, which an operator session or a session of its parent track does; ${REBASE}`);
  });
});
