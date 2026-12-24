import { randomUUID } from "node:crypto";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { readJson, writeJsonAtomic } from "../store/json.ts";
import type { Repo } from "../store/records.ts";
import { statePath } from "./paths.ts";
import { RECORDING_WAIT_MS } from "./ticket-files.ts";

const MARK_PREFIX = "direct-";
const MARK_SUFFIX = ".json";

const markSchema = z.object({ commits: z.array(z.string()), at: z.string() });

type Mark = z.infer<typeof markSchema>;

const marksFolder = (repo: Pick<Repo, "stateDir">): string => statePath(repo, "landing");

const isYoung = (mark: Mark, now: Date): boolean => now.getTime() - Date.parse(mark.at) < RECORDING_WAIT_MS;

async function marks(repo: Pick<Repo, "stateDir">): Promise<{ path: string; mark: Mark | undefined }[]> {
  const names = (await readdir(marksFolder(repo)).catch(() => [])).filter((name) => name.startsWith(MARK_PREFIX) && name.endsWith(MARK_SUFFIX));
  return Promise.all(names.map(async (name) => {
    const path = join(marksFolder(repo), name);
    return { path, mark: await readJson(path, markSchema).catch(() => undefined) };
  }));
}

export async function markedCommits(repo: Pick<Repo, "stateDir">, now: Date): Promise<string[]> {
  return (await marks(repo)).flatMap(({ mark }) => (mark !== undefined && isYoung(mark, now) ? mark.commits : []));
}

export async function markLanding(repo: Pick<Repo, "stateDir">, commits: readonly string[], now = new Date()): Promise<string> {
  for (const { path, mark } of await marks(repo)) {
    if (mark === undefined || !isYoung(mark, now)) await rm(path, { force: true });
  }
  const path = join(marksFolder(repo), `${MARK_PREFIX}${randomUUID().slice(0, 8)}${MARK_SUFFIX}`);
  await writeJsonAtomic(path, { commits: [...commits], at: now.toISOString() });
  return path;
}

export const unmark = (path: string | undefined): Promise<void> => (path === undefined ? Promise.resolve() : rm(path, { force: true }));
