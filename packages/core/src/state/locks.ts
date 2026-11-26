import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { TallyError } from "../errors.ts";
import { statePath } from "../land/paths.ts";
import type { Repo } from "../store/records.ts";
import { StateFile } from "./file.ts";
import { listSessions, type Session } from "./sessions.ts";

export const heldLockSchema = z.object({
  name: z.string().min(1),
  sessionId: z.string().min(1),
  agent: z.string().min(1),
  track: z.string().min(1),
  note: z.string(),
  since: z.string(),
});

export type HeldLock = z.infer<typeof heldLockSchema>;

const locksSchema = z.object({ locks: z.array(heldLockSchema) });

export const locksFile = (repo: Repo): StateFile<{ locks: HeldLock[] }> =>
  new StateFile(statePath(repo, "locks.json"), locksSchema, () => ({ locks: [] }));

export const MOST_LOCK_WAIT_SECONDS = 30;

const LOCK_POLL_MS = 250;
const MS_PER_SECOND = 1_000;

export class LockHeld extends TallyError {
  constructor(name: string, held: HeldLock) {
    super(`'${name}' is held by ${held.agent} (session ${held.sessionId}, track ${held.track}) since ${held.since}: ${held.note}`);
    this.name = "LockHeld";
  }
}

export interface LockWait {
  seconds?: number;
  signal?: AbortSignal | undefined;
  pollMs?: number;
}

const openIds = async (repo: Repo): Promise<ReadonlySet<string>> => new Set((await listSessions(repo)).map((open) => open.id));

const ofOpen = (locks: readonly HeldLock[], open: ReadonlySet<string>): HeldLock[] => locks.filter((lock) => open.has(lock.sessionId));

export async function acquireLock(repo: Repo, session: Session, name: string, note: string, now = new Date()): Promise<HeldLock> {
  if (!repo.config.locks.includes(name)) throw new TallyError(`no lock '${name}'; known: ${repo.config.locks.join(", ")}`);
  return locksFile(repo).update(async (state) => {
    const open = await openIds(repo);
    if (!open.has(session.id)) throw new TallyError(`session ${session.id} is not open, so it takes no lock`);
    const live = ofOpen(state.locks, open);
    const held = live.find((l) => l.name === name);
    if (held !== undefined && held.sessionId !== session.id) throw new LockHeld(name, held);
    const lock: HeldLock = { name, sessionId: session.id, agent: session.agent, track: session.track, note, since: held?.since ?? now.toISOString() };
    return { value: { locks: [...live.filter((l) => l.name !== name), lock] }, result: lock };
  });
}

export async function releaseLock(repo: Repo, session: Session, name: string): Promise<HeldLock> {
  return locksFile(repo).update(async (state) => {
    const live = ofOpen(state.locks, await openIds(repo));
    const held = live.find((l) => l.name === name);
    if (held === undefined) throw new TallyError(`'${name}' is not held`);
    if (held.sessionId !== session.id) throw new TallyError(`'${name}' is held by session ${held.sessionId}, not this one`);
    return { value: { locks: live.filter((l) => l !== held) }, result: held };
  });
}

export async function releaseLocksOf(repo: Repo, sessionId: string): Promise<HeldLock[]> {
  return locksFile(repo).update((state) => ({
    value: { locks: state.locks.filter((l) => l.sessionId !== sessionId) },
    result: state.locks.filter((l) => l.sessionId === sessionId),
  }));
}

export async function listLocks(repo: Repo): Promise<HeldLock[]> {
  return ofOpen((await locksFile(repo).read()).locks, await openIds(repo));
}

const isAborted = (signal: AbortSignal | undefined): boolean => signal?.aborted === true;

const pause = (ms: number, signal: AbortSignal | undefined): Promise<void> => delay(ms, undefined, signal === undefined ? {} : { signal }).catch(() => undefined);

async function stillOpen(repo: Repo, session: Session, name: string): Promise<void> {
  if (!(await listSessions(repo)).some((open) => open.id === session.id)) throw new TallyError(`session ${session.id} ended while it waited for '${name}'`);
}

export async function acquireLockWaiting(repo: Repo, session: Session, name: string, note: string, { seconds = 0, signal, pollMs = LOCK_POLL_MS }: LockWait = {}): Promise<HeldLock> {
  const until = Date.now() + seconds * MS_PER_SECOND;
  for (;;) {
    try {
      return await acquireLock(repo, session, name, note);
    } catch (error: unknown) {
      const left = until - Date.now();
      if (!(error instanceof LockHeld) || left <= 0 || isAborted(signal)) throw error;
      await pause(Math.min(pollMs, left), signal);
      if (isAborted(signal)) throw error;
      await stillOpen(repo, session, name);
    }
  }
}
