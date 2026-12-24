import { z } from "zod";
import { TallyError, messageOf } from "../errors.ts";
import { statePath } from "../land/paths.ts";
import { writeJsonAtomic } from "../store/json.ts";
import { withLock } from "../store/lock.ts";
import type { Repo } from "../store/records.ts";
import { StateFile } from "./file.ts";

export const MOST_ENDED = 200;
export const LIMIT_KEYS = ["sessions.idleMinutes", "sessions.operatorIdleMinutes"] as const;
export type LimitKey = (typeof LIMIT_KEYS)[number];
export const ENDED_FILE = "ended.json";

const endedSchema = z.object({
  id: z.string().min(1),
  agent: z.string().min(1),
  track: z.string().min(1),
  at: z.string(),
  why: z.enum(["closed", "expired"]),
  idleMinutes: z.number().int().nonnegative().optional(),
  limitMinutes: z.number().positive().optional(),
  limitKey: z.enum(LIMIT_KEYS).optional(),
});

const endedFileSchema = z.object({ sessions: z.array(endedSchema) });

export type EndedSession = z.infer<typeof endedSchema>;
export type EndWhy = { why: "closed" } | { why: "expired"; idleMinutes: number; limitMinutes?: number; limitKey?: LimitKey };

export const CLOSED: EndWhy = { why: "closed" };

const endedFile = (repo: Pick<Repo, "stateDir">): StateFile<z.infer<typeof endedFileSchema>> => new StateFile(statePath(repo, ENDED_FILE), endedFileSchema, () => ({ sessions: [] }));

export const STARTED_AGAIN = "the list of ended sessions could not be read, so it was started again with this ending";

async function heldEndings(file: StateFile<z.infer<typeof endedFileSchema>>): Promise<{ sessions: EndedSession[]; unread?: string }> {
  try {
    return { sessions: (await file.read()).sessions };
  } catch (error: unknown) {
    return { sessions: [], unread: messageOf(error) };
  }
}

export async function keepEnded(repo: Pick<Repo, "stateDir">, ended: EndedSession): Promise<string | undefined> {
  const file = endedFile(repo);
  return withLock(file.path, async () => {
    const held = await heldEndings(file);
    await writeJsonAtomic(file.path, endedFileSchema.parse({ sessions: [...held.sessions, ended].slice(-MOST_ENDED) }));
    return held.unread === undefined ? undefined : `${STARTED_AGAIN}: ${held.unread}`;
  });
}

const MINUTE_END = 16;
const shownTime = (at: string): string => `${at.slice(0, MINUTE_END).replace("T", " ")} UTC`;

const minutes = (count: number): string => `${count} idle minute${count === 1 ? "" : "s"}`;

function endedSentence(one: EndedSession): string {
  const who = `session ${one.id} (${one.agent} on ${one.track})`;
  const limit = one.limitMinutes === undefined || one.limitKey === undefined ? "" : `, past its limit of ${one.limitMinutes} (${one.limitKey})`;
  const what = one.why === "expired" ? `expired at ${shownTime(one.at)} after ${minutes(one.idleMinutes ?? 0)}${limit}` : `was closed at ${shownTime(one.at)}`;
  return `${who} ${what}; open a new one with session_open`;
}

export async function endedIn(repo: Pick<Repo, "stateDir">, id: string): Promise<string | undefined> {
  try {
    const found = (await endedFile(repo).read()).sessions.filter((one) => one.id === id).at(-1);
    return found === undefined ? undefined : endedSentence(found);
  } catch {
    return undefined;
  }
}

export const unknownSession = (id: string, more = ""): TallyError => new TallyError(`no session ${id}; open one with session_open${more}`);

export async function noSession(repo: Pick<Repo, "stateDir">, id: string): Promise<TallyError> {
  const ended = await endedIn(repo, id);
  return ended === undefined ? unknownSession(id) : new TallyError(ended);
}
