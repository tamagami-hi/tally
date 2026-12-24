import { setTimeout as delay } from "node:timers/promises";
import { describe, expect, test } from "vitest";
import { acquireLock, acquireLockWaiting, listLocks, locksFile, releaseLock } from "../../src/state/locks.ts";
import { closeSession, openSession } from "../../src/state/sessions.ts";
import { holding } from "../support/pending.ts";
import { makeTracked } from "../support/tracked.ts";

const FAST = { pollMs: 20 };

function watched(): { signal: AbortSignal; pausing: Promise<void> } {
  const { signal } = new AbortController();
  const listen = signal.addEventListener.bind(signal);
  const pausing = new Promise<void>((paused) => {
    signal.addEventListener = (...args: Parameters<AbortSignal["addEventListener"]>) => {
      paused();
      listen(...args);
    };
  });
  return { signal, pausing };
}

async function twoSessions() {
  const { repo, trees } = await makeTracked();
  const data = await openSession(repo, { worktree: trees["data"]!, track: "data", agent: "a" });
  const engine = await openSession(repo, { worktree: trees["engine"]!, track: "engine", agent: "b" });
  await acquireLock(repo, data, "evidence", "B2 measurements");
  return { repo, data, engine };
}

describe("a lock asked for with a wait", () => {
  test("is taken once its holder releases it within the wait, and the wait ends then", async () => {
    const { repo, data, engine } = await twoSessions();

    const waiting = acquireLockWaiting(repo, engine, "evidence", "T9 measurements", { seconds: 5, ...FAST });
    await delay(150);
    await releaseLock(repo, data, "evidence");
    const started = Date.now();
    const lock = await waiting;

    expect(lock).toMatchObject({ name: "evidence", agent: "b", track: "engine", note: "T9 measurements" });
    expect(Date.now() - started).toBeLessThan(1_000);
    expect((await listLocks(repo)).map((held) => held.sessionId)).toEqual([engine.id]);
  });

  test("answers the refusal that names the holder when the time is up, as a call with no wait does", async () => {
    const { repo, engine } = await twoSessions();
    const started = Date.now();

    await expect(acquireLockWaiting(repo, engine, "evidence", "y", { seconds: 1, ...FAST })).rejects.toThrow(/^'evidence' is held by a \(session .*: B2 measurements$/);
    expect(Date.now() - started).toBeGreaterThanOrEqual(1_000);
    await expect(acquireLockWaiting(repo, engine, "evidence", "y", FAST)).rejects.toThrow(/is held by a/);
  });

  test("refuses a name the config does not list at once, whatever the wait", async () => {
    const { repo, engine } = await twoSessions();
    const started = Date.now();

    await expect(acquireLockWaiting(repo, engine, "gpu", "y", { seconds: 30, ...FAST })).rejects.toThrow("no lock 'gpu'; known: landing, evidence");
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  test("does not hold the locks file while it waits, so a release can be written meanwhile", async () => {
    const { repo, data, engine } = await twoSessions();

    const waiting = acquireLockWaiting(repo, engine, "evidence", "y", { seconds: 5, ...FAST });
    await delay(100);
    const held = await holding(locksFile(repo).path);
    await held.release();
    await releaseLock(repo, data, "evidence");

    expect((await waiting).sessionId).toBe(engine.id);
  });

  test("ends at once, taking nothing, when its signal is aborted", async () => {
    const { repo, data, engine } = await twoSessions();
    const stop = new AbortController();

    const waiting = acquireLockWaiting(repo, engine, "evidence", "y", { seconds: 30, signal: stop.signal, ...FAST });
    await delay(100);
    const started = Date.now();
    stop.abort();
    await expect(waiting).rejects.toThrow(/is held by a/);
    await releaseLock(repo, data, "evidence");
    await delay(100);

    expect(Date.now() - started).toBeLessThan(1_000);
    expect(await listLocks(repo)).toEqual([]);
  });

  test("takes nothing for a session that ended while it waited", async () => {
    const { repo, data, engine } = await twoSessions();
    const { signal, pausing } = watched();

    const ended = acquireLockWaiting(repo, engine, "evidence", "y", { seconds: 5, signal, ...FAST }).then(() => undefined, (error: unknown) => error);
    await pausing;
    await closeSession(repo, engine.id);
    await releaseLock(repo, data, "evidence");

    expect(await ended).toMatchObject({ message: `session ${engine.id} ended while it waited for 'evidence'` });
    expect(await listLocks(repo)).toEqual([]);
  });
});
