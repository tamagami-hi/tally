import { describe, expect, test } from "vitest";
import { joinQueue, queueFile, ticketView } from "../../src/land/queue.ts";
import { landTrack } from "../../src/land/run.ts";
import { advance } from "../../src/land/turn.ts";
import { isUnder } from "../../src/land/paths.ts";
import type { Repo } from "../../src/store/records.ts";
import { commitOn, edit, landingFixture } from "../support/landing.ts";
import { landing, ready, runHead } from "../support/queue.ts";
import { sh } from "../support/repo.ts";

const EVIL = " web/evil.ts";
const limited = (repo: Repo, paths: string[]): Repo => ({ ...repo, config: { ...repo.config, tracks: repo.config.tracks.map((track) => (track.name === "data" ? { ...track, paths } : track)) } });

describe("a file's name, compared as git gives it", () => {
  test("a name that begins or breaks with a space is not under the folder it resembles", () => {
    expect(isUnder(["web"], " web/x.ts")).toBe(false);
    expect(isUnder(["web"], "web /x.ts")).toBe(false);
    expect(isUnder([" web "], "web/x.ts")).toBe(true);
  });

  test("a commit on the branch under a folder named ' web' is refused at the join, named as git has it", async () => {
    const q = await ready();
    const repo = limited(q.repo, ["web"]);
    await commitOn(q.tree, EVIL, "feat: beside web");

    await expect(joinQueue(repo, q.session, { files: [] })).rejects.toThrow(`data lands only web, and this landing brings files outside them: already committed on track/data: ${EVIL}; `);
    expect((await queueFile(repo).read()).tickets).toEqual([]);
  });

  test("the same commit made after the join fails the ticket at its turn, and main does not move", async () => {
    const q = await ready();
    const repo = limited(q.repo, ["web"]);
    await edit(q.tree, "web/a.ts");
    const ticket = await joinQueue(repo, q.session, landing(["web/a.ts"]));
    await commitOn(q.tree, EVIL, "feat: beside web, after the join");
    const main = await q.main();

    await advance(repo);

    const seen = await ticketView(repo, ticket.id);
    expect(seen.state).toBe("failed");
    expect(seen.problem).toContain(`already committed on track/data: ${EVIL};`);
    expect(await q.main()).toBe(main);
  });

  test("landTrack refuses it too", async () => {
    const f = await landingFixture("true");
    const repo = limited(f.repo, ["web"]);
    await commitOn(f.tree, EVIL, "feat: beside web");
    const main = await f.main();

    await expect(landTrack(repo, { track: "data", files: [] }, f.deps)).rejects.toThrow(`already committed on track/data: ${EVIL};`);
    expect(await f.main()).toBe(main);
  });

  test("a file named with a leading ./ still lands", async () => {
    const q = await ready();
    const repo = limited(q.repo, ["web"]);
    await edit(q.tree, "web/a.ts");

    const ticket = await joinQueue(repo, q.session, landing(["./web/a.ts"]));
    await advance(repo);
    expect(await runHead(repo)).toBe(0);
    await advance(repo);

    expect((await ticketView(repo, ticket.id)).state).toBe("landed");
    expect(await sh(q.root, ["log", "-1", "--format=%s", "main"])).toBe("feat(data): the task");
  });
});
