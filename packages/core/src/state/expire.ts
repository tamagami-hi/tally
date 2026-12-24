import { TallyError, messageOf } from "../errors.ts";
import { isActive, queueFile } from "../land/queue.ts";
import { logActivity, readActivity } from "../records/activity.ts";
import { keepsContextAsRecords } from "../schema/config.ts";
import type { Repo } from "../store/records.ts";
import { endSession } from "./end.ts";
import type { LimitKey } from "./ended.ts";
import { isOperator, listSessions, type Session } from "./sessions.ts";

export const DEFAULT_IDLE_MINUTES = 240;

export const EXPIRED_VERB = "session_expire";

const MS_PER_MINUTE = 60_000;

export interface IdleSessions {
  closed: Session[];
  problems: string[];
}

async function alreadyLogged(repo: Repo, session: Session): Promise<boolean> {
  const { events } = await readActivity(repo, { since: session.lastSeenAt });
  return events.some((event) => event.session === session.id && event.verb === EXPIRED_VERB);
}

const idleMinutes = (session: Session, now: Date): number => Math.floor((now.getTime() - Date.parse(session.lastSeenAt)) / MS_PER_MINUTE);

const unlogged = (session: Session, reason: string): string => `${session.agent}'s session on track ${session.track} was ended as idle, but its expiry was not logged: ${reason}`;

async function logExpiry(repo: Repo, session: Session, now: Date): Promise<string | undefined> {
  if (!keepsContextAsRecords(repo.config)) return undefined;
  try {
    if (await alreadyLogged(repo, session)) return undefined;
    await logActivity(repo, { session: session.id, track: session.track, agent: session.agent, verb: EXPIRED_VERB, target: `idle ${idleMinutes(session, now)} min` }, now);
    return undefined;
  } catch (error: unknown) {
    return unlogged(session, messageOf(error));
  }
}

interface IdleLimit {
  minutes: number;
  key: LimitKey;
}

export function idleLimitOf(repo: Repo, session: Pick<Session, "track">): IdleLimit {
  const own = repo.config.sessions?.operatorIdleMinutes;
  if (own !== undefined && isOperator(repo, session)) return { minutes: own, key: "sessions.operatorIdleMinutes" };
  return { minutes: repo.config.sessions?.idleMinutes ?? DEFAULT_IDLE_MINUTES, key: "sessions.idleMinutes" };
}

export async function closeIdleSessions(repo: Repo, now = new Date()): Promise<IdleSessions> {
  const isQuiet = (session: Session): boolean => now.getTime() - Date.parse(session.lastSeenAt) > idleLimitOf(repo, session).minutes * MS_PER_MINUTE;
  const closed: Session[] = [];
  const problems: string[] = [];
  for (const { id } of (await listSessions(repo)).filter(isQuiet)) {
    const still = (await listSessions(repo)).find((session) => session.id === id);
    if (still === undefined || !isQuiet(still)) continue;
    const landing = (await queueFile(repo).read()).tickets.some((ticket) => ticket.sessionId === id && isActive(ticket));
    if (landing) continue;
    const problem = await logExpiry(repo, still, now);
    const limit = idleLimitOf(repo, still);
    const ended = await endSession(repo, id, now, { why: "expired", idleMinutes: idleMinutes(still, now), limitMinutes: limit.minutes, limitKey: limit.key });
    closed.push(ended.session);
    if (problem !== undefined) problems.push(problem);
    if (ended.problem !== undefined) problems.push(`${still.agent}'s session on track ${still.track} was ended as idle; ${ended.problem}`);
  }
  return { closed, problems };
}

export async function expireSessions(repo: Repo, now = new Date()): Promise<Session[]> {
  const { closed, problems } = await closeIdleSessions(repo, now);
  if (problems.length > 0) throw new TallyError(problems.join("; "));
  return closed;
}
