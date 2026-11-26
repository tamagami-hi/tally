import { join, relative } from "node:path";
import { z } from "zod";
import { git } from "../git/run.ts";
import { statePath } from "../land/paths.ts";
import { turnInProgress } from "../land/queue.ts";
import { StateFile } from "../state/file.ts";
import { listSessions } from "../state/sessions.ts";
import { LANDING_RETRIES, LockBusy, withLock } from "../store/lock.ts";
import type { Repo } from "../store/records.ts";
import { ACTIVITY_DIR } from "./activity.ts";
import { commitHeld, landingLockPath, recordsMode } from "./commit.ts";

const SUBJECT = "activity log, closed after a records commit";

const committedSchema = z.object({ sessions: z.array(z.string().min(1)) });

const committedFile = (repo: Pick<Repo, "stateDir">): StateFile<{ sessions: string[] }> => new StateFile(statePath(repo, "committed.json"), committedSchema, () => ({ sessions: [] }));

export async function markRecordsCommitted(repo: Repo, sessionId: string): Promise<void> {
  const open = new Set((await listSessions(repo)).map((session) => session.id));
  await committedFile(repo).update((state) => ({ value: { sessions: [...new Set([...state.sessions.filter((id) => open.has(id)), sessionId])] }, result: undefined }));
}

const takenMark = (repo: Repo, sessionId: string): Promise<boolean> =>
  committedFile(repo).update((state) => ({ value: { sessions: state.sessions.filter((id) => id !== sessionId) }, result: state.sessions.includes(sessionId) }));

async function waitingPaths(repo: Repo): Promise<string[]> {
  const status = await git(repo.root, ["status", "--porcelain=v1", "--untracked-files=all", "--", repo.config.records.dir]);
  return status.stdout.split("\n").filter((line) => line !== "").map((line) => line.slice(3));
}

async function logLinesOnly(repo: Repo): Promise<string | null> {
  const logDir = relative(repo.root, join(repo.recordsDir, ACTIVITY_DIR));
  const waiting = await waitingPaths(repo);
  if (waiting.length === 0 || !waiting.every((path) => path.startsWith(`${logDir}/`))) return null;
  return (await commitHeld(repo, () => SUBJECT, undefined, logDir)).commit;
}

export async function commitLogAfterRecords(repo: Repo, sessionId: string): Promise<string | null> {
  if (!(await takenMark(repo, sessionId)) || recordsMode(repo.config) === "never") return null;
  try {
    return await withLock(landingLockPath(repo), async () => ((await turnInProgress(repo)) ? null : logLinesOnly(repo)), LANDING_RETRIES);
  } catch (error: unknown) {
    if (error instanceof LockBusy) return null;
    throw error;
  }
}
