import { setTimeout as delay } from "node:timers/promises";
import { describe, expect, test } from "vitest";
import { endSession } from "../../src/state/end.ts";
import { acquireLock, acquireLockWaiting, listLocks, locksFile, releaseLock } from "../../src/state/locks.ts";
import { closeSession, listSessions, openSession, sessionsFile } from "../../src/state/sessions.ts";
import type { Repo } from "../../src/store/records.ts";
import { holding } from "../support/pending.ts";
import { makeTracked } from "../support/tracked.ts";

const RUNS = 15;

async function twoSessions() {
  const { repo, trees } = await makeTracked();
  const data = await openSession(repo, { worktree: trees["data"]!, track: "data", agent: "a" });
  const engine = await openSession(repo, { worktree: trees["engine"]!, track: "engine", agent: "b" });
  return { repo, data, engine };
}

async function heldByClosed(repo: Repo): Promise<string[]> {
  const open = new Set((await listSessions(repo)).map((session) => session.id));
  return (await locksFile(repo).read()).locks.filter((lock) => !open.has(lock.sessionId)).map((lock) => `${lock.name} for ${lock.sessionId}`);
}

describe("a lock and the close of its session", () => {
  test("a waiter polling every 1 ms whose session is ended as the holder releases leaves no lock for it, in fifteen runs", { timeout: 60_000 }, async () => {
    const left: string[] = [];
    for (let run = 0; run < RUNS; run += 1) {
      const { repo, data, engine } = await twoSessions();
      await acquireLock(repo, data, "evidence", "B2");
      const waiting = acquireLockWaiting(repo, engine, "evidence", "T9", { seconds: 5, pollMs: 1 }).catch(() => undefined);
      await delay(20);

      await releaseLock(repo, data, "evidence");
      await endSession(repo, engine.id);
      await waiting;
      await delay(50);

      left.push(...(await heldByClosed(repo)));
    }

    expect(left).toEqual([]);
  });

  test("an unwaited acquire made while its session's close is under way leaves no lock for it", async () => {
    const { repo, engine } = await twoSessions();
    const sessions = await holding(sessionsFile(repo).path);
    const ending = endSession(repo, engine.id);
    await delay(100);

    const acquired = await acquireLock(repo, engine, "evidence", "T9").catch((error: unknown) => error);
    await sessions.release();
    await ending;

    expect(acquired).toBeDefined();
    expect(await heldByClosed(repo)).toEqual([]);
    expect(await listLocks(repo)).toEqual([]);
  });

  test("a lock left for a session that closed without releasing it, as a crash between the steps would leave it, is held by nobody and refuses nobody", async () => {
    const { repo, data, engine } = await twoSessions();
    await acquireLock(repo, engine, "evidence", "T9");
    await closeSession(repo, engine.id);

    const listed = await listLocks(repo);
    const taken = await acquireLock(repo, data, "evidence", "B2");

    expect(listed).toEqual([]);
    expect(taken.sessionId).toBe(data.id);
    expect((await locksFile(repo).read()).locks.map((lock) => lock.sessionId)).toEqual([data.id]);
  });

  test("a session that is not open takes no lock", async () => {
    const { repo, engine } = await twoSessions();
    await closeSession(repo, engine.id);

    await expect(acquireLock(repo, engine, "evidence", "T9")).rejects.toThrow(`session ${engine.id} is not open, so it takes no lock`);
    expect((await locksFile(repo).read()).locks).toEqual([]);
  });
});
