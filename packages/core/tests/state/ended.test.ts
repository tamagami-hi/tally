import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { addRepo } from "../../src/repos/list.ts";
import { stateDirOf } from "../../src/repos/home.ts";
import { Repos } from "../../src/repos/repos.ts";
import { endSession } from "../../src/state/end.ts";
import { closeIdleSessions } from "../../src/state/expire.ts";
import { getSession, openSession } from "../../src/state/sessions.ts";
import { openRepo } from "../../src/store/records.ts";
import { closeTrack } from "../../src/tracks/close.ts";
import { openTrack } from "../../src/tracks/open.ts";
import { opening } from "../support/opening.ts";
import { tmpDir } from "../support/tmp.ts";
import { makeTracked } from "../support/tracked.ts";

const OPENED = new Date("2026-12-10T05:00:00.000Z");
const MINUTE = 60_000;
const later = (minutes: number): Date => new Date(OPENED.getTime() + minutes * MINUTE);

describe("a call that names a session that ended", () => {
  test("is told that the session was closed, by whom and when", async () => {
    const { repo, trees } = await makeTracked();
    const data = await openSession(repo, { worktree: trees["data"]!, agent: "claude" }, OPENED);
    await endSession(repo, data.id, later(30));

    await expect(getSession(repo, data.id)).rejects.toThrow(`session ${data.id} (claude on data) was closed at 2026-12-10 05:30 UTC; open a new one with session_open`);
  });

  test("is told that the session expired as idle, when, and after how many minutes", async () => {
    const { repo, trees } = await makeTracked();
    const data = await openSession(repo, { worktree: trees["data"]!, agent: "claude" }, OPENED);

    await closeIdleSessions(repo, later(241));

    await expect(getSession(repo, data.id)).rejects.toThrow(`session ${data.id} (claude on data) expired at 2026-12-10 09:01 UTC after 241 idle minutes, past its limit of 240 (sessions.idleMinutes); open a new one with session_open`);
  });

  test("an id never seen is answered as before", async () => {
    const { repo } = await makeTracked();

    await expect(getSession(repo, "nobody")).rejects.toThrow(/^no session nobody; open one with session_open$/);
  });

  test("a session a track's close ended is told it was closed", async () => {
    const { repo, root, operator, fresh } = await opening();
    await openTrack(repo, operator, { name: "docs", purpose: "the docs" });
    const docs = await openSession(await fresh(), { worktree: join(root, ".temp/worktrees/docs"), agent: "kiro" }, OPENED);

    await closeTrack(await fresh(), operator, "docs", later(5), { endSessions: true });

    await expect(getSession(await fresh(), docs.id)).rejects.toThrow(`session ${docs.id} (kiro on docs) was closed at 2026-12-10 05:05 UTC`);
  });

  test("keeps the newest 200 endings, so the 201st drops the oldest", async () => {
    const { repo, trees } = await makeTracked();
    const seeded = Array.from({ length: 200 }, (_, n) => ({ id: `old-${n}`, agent: "a", track: "data", at: OPENED.toISOString(), why: "closed" }));
    const data = await openSession(repo, { worktree: trees["data"]!, agent: "claude" }, OPENED);
    await writeFile(join(repo.stateDir, "ended.json"), JSON.stringify({ sessions: seeded }));

    await endSession(repo, data.id, later(1));

    await expect(getSession(repo, "old-0")).rejects.toThrow(/^no session old-0; open one with session_open$/);
    await expect(getSession(repo, "old-1")).rejects.toThrow("session old-1 (a on data) was closed at 2026-12-10 05:00 UTC");
    await expect(getSession(repo, data.id)).rejects.toThrow(`session ${data.id} (claude on data) was closed at 2026-12-10 05:01 UTC`);
  });

  test("an ordinary lookup of an open session reads no file of endings, even an unreadable one", async () => {
    const { repo, trees } = await makeTracked();
    const data = await openSession(repo, { worktree: trees["data"]!, agent: "claude" }, OPENED);
    await writeFile(join(repo.stateDir, "ended.json"), "{ not json");

    expect((await getSession(repo, data.id)).id).toBe(data.id);
    await expect(getSession(repo, "nobody")).rejects.toThrow(/^no session nobody; open one with session_open$/);
  });

  test("the lookup across the list says the same", async () => {
    const home = await tmpDir("tally-home-");
    const { root, trees } = await makeTracked();
    await addRepo(home, { root, name: "alpha" });
    const repos = new Repos(home);
    const alpha = await repos.get("alpha");
    const data = await openSession(alpha, { worktree: trees["data"]!, agent: "claude" }, OPENED);

    await closeIdleSessions(await openRepo(root, { name: "alpha", stateDir: stateDirOf(home, "alpha") }), later(241));

    await expect(repos.ofSession(data.id)).rejects.toThrow(`session ${data.id} (claude on data) expired at 2026-12-10 09:01 UTC after 241 idle minutes, past its limit of 240 (sessions.idleMinutes); open a new one with session_open`);
    await expect(repos.ofSession("nobody")).rejects.toThrow(/^no session nobody; open one with session_open$/);
  });
});
