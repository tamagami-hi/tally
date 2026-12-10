import { randomUUID } from "node:crypto";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { z } from "zod";
import { TallyError } from "../errors.ts";
import { currentBranch, worktrees } from "../git/refs.ts";
import { statePath, worktreeOf } from "../land/paths.ts";
import type { Repo } from "../store/records.ts";
import { noSession } from "./ended.ts";
import { StateFile } from "./file.ts";
import { TRIALS_DIR } from "../trials/file.ts";

export const sessionSchema = z.object({
  id: z.string().min(1),
  track: z.string().min(1),
  worktree: z.string().min(1),
  branch: z.string().min(1),
  agent: z.string().min(1),
  openedAt: z.string(),
  lastSeenAt: z.string(),
});

export type Session = z.infer<typeof sessionSchema>;

const sessionsSchema = z.object({ sessions: z.array(sessionSchema) });

export const sessionsFile = (repo: Pick<Repo, "stateDir">): StateFile<{ sessions: Session[] }> =>
  new StateFile(statePath(repo, "sessions.json"), sessionsSchema, () => ({ sessions: [] }));

export interface OpenInput {
  worktree: string;
  track?: string;
  agent: string;
}

export function isOperator(repo: Repo, session: Pick<Session, "track">): boolean {
  return session.track === repo.config.mainBranch;
}

async function expectedBinding(repo: Repo, track: string): Promise<{ worktree: string; branch: string }> {
  if (track === repo.config.mainBranch) return { worktree: repo.root, branch: repo.config.mainBranch };
  const found = repo.config.tracks.find((t) => t.name === track);
  if (found === undefined) {
    const known = [repo.config.mainBranch, ...repo.config.tracks.map((t) => t.name)].join(", ");
    throw new TallyError(`no track '${track}'; known: ${known}`);
  }
  return { worktree: worktreeOf(repo, found), branch: found.branch };
}

export function trackAt(repo: Repo, worktree: string): string {
  const given = resolve(worktree);
  if (given === resolve(repo.root)) return repo.config.mainBranch;
  const trial = relative(resolve(repo.root, TRIALS_DIR), given);
  if (trial !== "" && !trial.startsWith("..") && !isAbsolute(trial)) throw new TallyError(`${given} is the checkout of the trial ${trial.split(sep)[0] ?? trial}: a trial lands nothing and opens no session; run its checks with its runner and --task`);
  const found = repo.config.tracks.find((track) => resolve(worktreeOf(repo, track)) === given);
  if (found === undefined) {
    const known = repo.config.tracks.map((track) => `${track.name} (${worktreeOf(repo, track)})`).join(", ");
    throw new TallyError(`${given} is not the worktree of any track of ${repo.name}; its tracks: ${known === "" ? "none" : known}; its own checkout: ${repo.root}`);
  }
  return found.name;
}

export async function openSession(repo: Repo, input: OpenInput, now = new Date()): Promise<Session> {
  const track = input.track ?? trackAt(repo, input.worktree);
  const expected = await expectedBinding(repo, track);
  const given = resolve(input.worktree);
  if (given !== resolve(expected.worktree)) throw new TallyError(`${given} is not the worktree of track ${track} (${expected.worktree})`);
  const known = new Set([...(await worktrees(repo.root)).values()].map((p) => resolve(p)));
  if (!known.has(given)) throw new TallyError(`${given} is not a worktree of ${repo.root}`);
  const branch = await currentBranch(given);
  if (branch !== expected.branch) throw new TallyError(`worktree ${given} is not on branch ${expected.branch} (it is on ${branch === "" ? "no branch" : branch})`);
  const session: Session = { id: randomUUID(), track, worktree: given, branch, agent: input.agent, openedAt: now.toISOString(), lastSeenAt: now.toISOString() };
  await sessionsFile(repo).update((state) => ({ value: { sessions: [...state.sessions, session] }, result: undefined }));
  return session;
}

class NotOpen extends TallyError {}

export async function getSession(repo: Repo, id: string, now = new Date()): Promise<Session> {
  try {
    return await sessionsFile(repo).update((state) => {
      const found = state.sessions.find((s) => s.id === id);
      if (found === undefined) throw new NotOpen(id);
      const touched = { ...found, lastSeenAt: now.toISOString() };
      return { value: { sessions: state.sessions.map((s) => (s.id === id ? touched : s)) }, result: touched };
    });
  } catch (error: unknown) {
    if (error instanceof NotOpen) throw await noSession(repo, id);
    throw error;
  }
}

export async function markSeen(repo: Repo, id: string, now = new Date()): Promise<Session | undefined> {
  return sessionsFile(repo).update((state) => {
    const found = state.sessions.find((s) => s.id === id);
    if (found === undefined) return { value: state, result: undefined };
    const seen = { ...found, lastSeenAt: now.toISOString() };
    return { value: { sessions: state.sessions.map((s) => (s.id === id ? seen : s)) }, result: seen };
  });
}

export async function closeSession(repo: Repo, id: string): Promise<Session> {
  return sessionsFile(repo).update((state) => {
    const found = state.sessions.find((s) => s.id === id);
    if (found === undefined) throw new TallyError(`no session ${id}`);
    return { value: { sessions: state.sessions.filter((s) => s.id !== id) }, result: found };
  });
}

export async function listSessions(repo: Pick<Repo, "stateDir">): Promise<Session[]> {
  return (await sessionsFile(repo).read()).sessions;
}

export function mayWrite(repo: Repo, session: Pick<Session, "track">, track: string): boolean {
  if (isOperator(repo, session) || session.track === track) return true;
  return repo.config.tracks.find((one) => one.name === track)?.parent === session.track;
}

export function assertMayWrite(repo: Repo, session: Session, track: string): void {
  if (mayWrite(repo, session, track)) return;
  throw new TallyError(`session ${session.id} is bound to track ${session.track} and may not write track ${track}'s records`);
}
