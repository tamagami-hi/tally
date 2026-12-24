import { messageOf } from "../errors.ts";
import { writeRunner } from "../land/runner.ts";
import { listSessions } from "../state/sessions.ts";
import { reopenRepo, type Repo } from "../store/records.ts";

export interface RunnersWritten {
  written: number;
  failed?: { worktree: string; why: string }[];
}

export async function writeOpenRunners(repo: Repo): Promise<RunnersWritten> {
  const fresh = await reopenRepo(repo);
  const byWorktree = new Map((await listSessions(fresh)).map((session) => [session.worktree, session.track]));
  const failed: { worktree: string; why: string }[] = [];
  let written = 0;
  for (const [worktree, track] of byWorktree) {
    try {
      await writeRunner(fresh, worktree, track);
      written += 1;
    } catch (error: unknown) {
      failed.push({ worktree, why: messageOf(error) });
    }
  }
  return { written, ...(failed.length === 0 ? {} : { failed }) };
}
