import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { joinQueue, queueFile, ticketView } from "../../src/land/queue.ts";
import { landTrack } from "../../src/land/run.ts";
import { advance } from "../../src/land/turn.ts";
import type { Repo } from "../../src/store/records.ts";
import { commitOn, edit, landingFixture } from "../support/landing.ts";
import { landing, ready, runHead } from "../support/queue.ts";
import { sh } from "../support/repo.ts";

const WAY_OUT = "track_edit with addPaths widens a track, which an operator session or a session of its parent track does";

const limited = (repo: Repo, paths: string[]): Repo => ({ ...repo, config: { ...repo.config, tracks: repo.config.tracks.map((track) => (track.name === "data" ? { ...track, paths } : track)) } });

async function landHead(repo: Repo, ticket: string) {
  await advance(repo);
  expect(await runHead(repo)).toBe(0);
  await advance(repo);
  return ticketView(repo, ticket);
}

async function onMain(root: string, file: string, subject: string): Promise<void> {
  await writeFile(join(root, file), "main\n");
  await sh(root, ["add", "--", file]);
  await sh(root, ["commit", "-q", "-m", subject]);
}

describe("a track's paths stored with a closing slash or a leading ./", () => {
  test("a track stored as web/ queues a landing of web/src/x.ts, and it lands", async () => {
    const q = await ready();
    const repo = limited(q.repo, ["web/"]);
    await edit(q.tree, "web/src/x.ts");

    const ticket = await joinQueue(repo, q.session, landing(["web/src/x.ts"]));

    expect(ticket.state).toBe("queued");
    expect((await landHead(repo, ticket.id)).state).toBe("landed");
  });

  test("a track stored as ./web queues the same landing", async () => {
    const q = await ready();
    const repo = limited(q.repo, ["./web"]);
    await edit(q.tree, "web/src/x.ts");

    expect((await joinQueue(repo, q.session, landing(["web/src/x.ts"]))).state).toBe("queued");
  });

  test("web does not cover web2/x.ts, and the refusal says the file was named in files", async () => {
    const q = await ready();
    const repo = limited(q.repo, ["web"]);
    await edit(q.tree, "web2/x.ts");

    await expect(joinQueue(repo, q.session, landing(["web2/x.ts"]))).rejects.toThrow(`data lands only web, and this landing brings files outside them: named in files: web2/x.ts; ${WAY_OUT}`);
  });
});

describe("what the branch already holds", () => {
  test("a commit on the branch outside the paths refuses a landing with no files, and queues nothing", async () => {
    const q = await ready();
    const repo = limited(q.repo, ["web"]);
    await commitOn(q.tree, "src/x.rs", "feat: outside");

    await expect(joinQueue(repo, q.session, { files: [] })).rejects.toThrow(`data lands only web, and this landing brings files outside them: already committed on track/data: src/x.rs; ${WAY_OUT}`);
    expect((await queueFile(repo).read()).tickets).toEqual([]);
  });

  test("names the files given in files and the files committed on the branch apart, each list bounded", async () => {
    const q = await ready();
    const repo = limited(q.repo, ["web"]);
    for (let n = 0; n < 22; n += 1) await commitOn(q.tree, `lib/f${String(n).padStart(2, "0")}.rs`, `feat: f${n}`);
    await edit(q.tree, "src/a.rs");

    const refused = joinQueue(repo, q.session, landing(["src/a.rs"]));

    await expect(refused).rejects.toThrow(/^data lands only web, and this landing brings files outside them: named in files: src\/a\.rs; already committed on track\/data: lib\/f00\.rs, .*lib\/f19\.rs and 2 more; track_edit/);
  });

  test("the same commit made after the landing joined fails the ticket at its turn, and main does not move", async () => {
    const q = await ready();
    const repo = limited(q.repo, ["web"]);
    await edit(q.tree, "web/a.ts");
    const ticket = await joinQueue(repo, q.session, landing(["web/a.ts"]));
    await commitOn(q.tree, "src/x.rs", "feat: outside, after the join");
    const main = await q.main();

    await advance(repo);

    const seen = await ticketView(repo, ticket.id);
    expect(seen.state).toBe("failed");
    expect(seen.problem).toContain(`data lands only web, and this landing brings files outside them: already committed on track/data: src/x.rs; ${WAY_OUT}`);
    expect(await q.main()).toBe(main);
    expect(await sh(q.tree, ["status", "--porcelain"])).toBe("A  web/a.ts");
  });

  test("a branch that merged a newer main brings only its own changes, so main's new files outside the paths refuse nothing", async () => {
    const q = await ready();
    const repo = limited(q.repo, ["web"]);
    await commitOn(q.tree, "web/b.ts", "feat: b");
    await onMain(q.root, "src/main-side.rs", "feat: on main");
    await sh(q.tree, ["merge", "-q", "--no-edit", "main"]);
    await onMain(q.root, "src/later.rs", "feat: later on main");
    await edit(q.tree, "web/a.ts");

    const ticket = await joinQueue(repo, q.session, landing(["web/a.ts"]));

    expect((await landHead(repo, ticket.id)).state).toBe("landed");
  });

  test("a branch rebased onto a newer main brings only its own changes", async () => {
    const q = await ready();
    const repo = limited(q.repo, ["web"]);
    await commitOn(q.tree, "web/b.ts", "feat: b");
    await onMain(q.root, "src/main-side.rs", "feat: on main");
    await sh(q.tree, ["rebase", "-q", "main"]);

    const ticket = await joinQueue(repo, q.session, { files: [] });

    expect((await landHead(repo, ticket.id)).state).toBe("landed");
  });

  test("a track with no paths lands any file, committed on its branch or named", async () => {
    const q = await ready();
    await commitOn(q.tree, "src/x.rs", "feat: anywhere");
    await edit(q.tree, "lib/y.rs");

    const ticket = await joinQueue(q.repo, q.session, landing(["lib/y.rs"]));

    expect((await landHead(q.repo, ticket.id)).state).toBe("landed");
  });
});

describe("the direct landing", () => {
  test("refuses a commit on the branch outside the paths, inside the landing lock, before any test runs", async () => {
    const f = await landingFixture("true");
    const repo = limited(f.repo, ["web/"]);
    await commitOn(f.tree, "src/x.rs", "feat: outside");
    const main = await f.main();

    await expect(landTrack(repo, { track: "data", files: [] }, f.deps)).rejects.toThrow(`data lands only web, and this landing brings files outside them: already committed on track/data: src/x.rs; ${WAY_OUT}`);
    expect(await f.main()).toBe(main);
    expect(await f.runs()).toEqual([]);
  });

  test("lands a named file under a path stored with a closing slash", async () => {
    const f = await landingFixture("true");
    const repo = limited(f.repo, ["web/"]);
    await edit(f.tree, "web/src/x.ts");

    const landed = await landTrack(repo, { track: "data", files: ["web/src/x.ts"], messageFile: f.message }, f.deps);

    expect(landed.commits).toHaveLength(1);
    expect(await f.main()).toBe(await f.head());
  });
});
