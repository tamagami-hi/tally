import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { endSession } from "../../src/state/end.ts";
import { closeIdleSessions } from "../../src/state/expire.ts";
import { getSession, openSession } from "../../src/state/sessions.ts";
import { makeTracked } from "../support/tracked.ts";

const OPENED = new Date("2026-12-10T05:00:00.000Z");
const later = (minutes: number): Date => new Date(OPENED.getTime() + minutes * 60_000);
const STARTED_AGAIN = "the list of ended sessions could not be read, so it was started again with this ending";

describe("a list of ended sessions that cannot be read (6d)", () => {
  test("is replaced by one holding the ending at hand, and the problem is said once, by a close and by the idle expiry", async () => {
    const { repo, trees } = await makeTracked();
    const data = await openSession(repo, { worktree: trees["data"]!, agent: "claude" }, OPENED);
    const engine = await openSession(repo, { worktree: trees["engine"]!, agent: "kiro" }, OPENED);
    await writeFile(join(repo.stateDir, "ended.json"), "{ not json");

    const first = await endSession(repo, data.id, later(1));
    const second = await endSession(repo, engine.id, later(2));

    expect(first.problem).toContain(STARTED_AGAIN);
    expect(second.problem).toBeUndefined();
    await expect(getSession(repo, data.id)).rejects.toThrow(`session ${data.id} (claude on data) was closed at`);

    const idle = await openSession(repo, { worktree: trees["data"]!, agent: "quiet" }, OPENED);
    await writeFile(join(repo.stateDir, "ended.json"), "{ not json");
    const expired = await closeIdleSessions(repo, later(300));

    expect(expired.closed.map((one) => one.id)).toEqual([idle.id]);
    expect(expired.problems.filter((problem) => problem.includes(STARTED_AGAIN))).toHaveLength(1);
  });
});

describe("one idle minute (6f)", () => {
  test("is said in the singular", async () => {
    const { repo, trees } = await makeTracked();
    const data = await openSession(repo, { worktree: trees["data"]!, agent: "claude" }, OPENED);
    await writeFile(join(repo.stateDir, "ended.json"), JSON.stringify({ sessions: [{ id: "s-1", agent: "a", track: "data", at: OPENED.toISOString(), why: "expired", idleMinutes: 1 }] }));

    await expect(getSession(repo, "s-1")).rejects.toThrow("session s-1 (a on data) expired at 2026-12-10 05:00 UTC after 1 idle minute; open a new one with session_open");
    expect((await getSession(repo, data.id)).id).toBe(data.id);
  });
});
