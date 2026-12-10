import { z } from "zod";
import { TallyError } from "../errors.ts";
import { statePath } from "../land/paths.ts";
import type { Repo } from "../store/records.ts";
import { StateFile } from "./file.ts";

export const MOST_ENDED = 200;
export const ENDED_FILE = "ended.json";

const endedSchema = z.object({
  id: z.string().min(1),
  agent: z.string().min(1),
  track: z.string().min(1),
  at: z.string(),
  why: z.enum(["closed", "expired"]),
  idleMinutes: z.number().int().nonnegative().optional(),
});

const endedFileSchema = z.object({ sessions: z.array(endedSchema) });

export type EndedSession = z.infer<typeof endedSchema>;
export type EndWhy = { why: "closed" } | { why: "expired"; idleMinutes: number };

export const CLOSED: EndWhy = { why: "closed" };

const endedFile = (repo: Pick<Repo, "stateDir">): StateFile<z.infer<typeof endedFileSchema>> => new StateFile(statePath(repo, ENDED_FILE), endedFileSchema, () => ({ sessions: [] }));

export async function keepEnded(repo: Pick<Repo, "stateDir">, ended: EndedSession): Promise<void> {
  await endedFile(repo).update((file) => ({ value: { sessions: [...file.sessions, ended].slice(-MOST_ENDED) }, result: undefined }));
}

const MINUTE_END = 16;
const shownTime = (at: string): string => `${at.slice(0, MINUTE_END).replace("T", " ")} UTC`;

function endedSentence(one: EndedSession): string {
  const who = `session ${one.id} (${one.agent} on ${one.track})`;
  const what = one.why === "expired" ? `expired at ${shownTime(one.at)} after ${one.idleMinutes ?? 0} idle minutes` : `was closed at ${shownTime(one.at)}`;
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
