import type { CallToolResult } from "./respond.ts";
import { z } from "zod";
import { CloseUnfinished, LiveRepo, TallyError, cycleView, finishPendingClose, getSession, gitOut, listSessions, realFolder, stateDirOf, unusedKeysNote, type Repo, type Repos, type Session } from "@tally/core";
import { isWriting } from "./calling.ts";
import { SHARED_TEXT } from "./params.ts";
import { attempt, jsonText } from "./respond.ts";

export interface Opened {
  repo: Repo;
  worktree: string;
}

export interface Where {
  sessionId?: string | undefined;
  repo?: string | undefined;
  cycle?: number | undefined;
}

export interface ListedRepo {
  name: string;
  root: string;
  project: string;
  sessions: number;
  isDefault: boolean;
  problem?: string;
  note?: string;
}

export interface RepoSource {
  readonly instructions: string;
  readonly prefix?: string;
  forSession(sessionId: string): Promise<Repo>;
  forWorktree(path: string): Promise<Opened>;
  forRead(where: Where): Promise<Repo>;
  isOneOfMany(): Promise<boolean>;
  listed(): Promise<ListedRepo[]>;
}

export const CYCLE = z.number().int().positive().optional();

export const WHERE = {
  sessionId: z.string().optional().describe(SHARED_TEXT.sessionId),
  repo: z.string().optional().describe(SHARED_TEXT.repo),
};

export const isSource = (from: Repo | RepoSource): from is RepoSource => "forSession" in from;

export function oneRepo(first: Repo): RepoSource {
  const live = new LiveRepo(first);
  return {
    instructions: `tally tracks the build of ${first.config.name}. Open a session with session_open (your worktree and track) before any writing tool; read context_pack at your level first. Records change only through these tools; main is never pushed from here.`,
    forSession: () => live.current(),
    forWorktree: async (path) => ({ repo: await live.current(), worktree: path }),
    forRead: ({ repo: name }) => (name === undefined || name === first.name ? live.current() : Promise.reject(new TallyError(`this server serves only ${first.name}, not ${name}`))),
    isOneOfMany: async () => false,
    listed: async () => {
      const repo = await live.current();
      const problem = live.problem;
      return [{ name: repo.name, root: repo.root, project: repo.config.name, sessions: (await listSessions(repo)).length, isDefault: true, ...(problem === undefined ? {} : { problem }), ...noteOf(repo) }];
    },
  };
}

async function sessionsOf(repos: Repos, name: string): Promise<number> {
  try {
    return (await listSessions({ stateDir: stateDirOf(repos.home, name) })).length;
  } catch {
    return 0;
  }
}

const noteOf = (repo: Repo | undefined): { note?: string } => {
  const note = repo === undefined ? undefined : unusedKeysNote(repo.config);
  return note === undefined ? {} : { note };
};

async function opened(repos: Repos, name: string): Promise<Repo | undefined> {
  try {
    return await repos.get(name);
  } catch {
    return undefined;
  }
}

export function manyRepos(repos: Repos): RepoSource {
  return {
    instructions: "tally tracks the builds of the repositories in its list; repo_list names them. Begin with session_open: give it `worktree`, the absolute path of the folder you work in, and it finds the repository and your track. Each repository is separate: a session reads and writes only its own. Read context_pack at your level before you write. Records change only through these tools; main is never pushed from here.",
    forSession: async (sessionId) => (await repos.ofSession(sessionId)).repo,
    forWorktree: async (path) => {
      const folder = await realFolder(path);
      const repo = await repos.forPath(folder);
      return { repo, worktree: (await gitOut(folder, ["rev-parse", "--show-toplevel"])) ?? folder };
    },
    forRead: async ({ sessionId, repo: name }) => {
      if (sessionId === undefined) return name === undefined ? repos.default() : repos.get(name);
      const { repo } = await repos.ofSession(sessionId);
      if (name !== undefined && name !== repo.name) throw new TallyError(`session ${sessionId} is in ${repo.name}, not ${name}`);
      return repo;
    },
    isOneOfMany: async () => (await repos.entries()).length > 1,
    listed: async () => {
      const chosen = await repos.defaultName();
      const rows: ListedRepo[] = [];
      for (const entry of await repos.entries()) {
        const repo = await opened(repos, entry.name);
        const problem = repos.problem(entry.name);
        rows.push({ name: entry.name, root: entry.root, project: repo?.config.name ?? "", sessions: await sessionsOf(repos, entry.name), isDefault: entry.name === chosen, ...(problem === undefined ? {} : { problem }), ...noteOf(repo) });
      }
      return rows;
    },
  };
}

export const repoAddress = (name: string): string => `/r/${name}/mcp`;

export function boundRepo(repos: Repos, name: string): RepoSource {
  const many = manyRepos(repos);
  return {
    prefix: `/r/${name}`,
    instructions: `tally tracks the build of ${name} at this address, ${repoAddress(name)}: a read that names no session and no repo reads ${name}. Begin with session_open: give it \`worktree\`, the absolute path of the folder you work in, which must be in ${name}. Read context_pack at your level before you write. Records change only through these tools; main is never pushed from here.`,
    forSession: (sessionId) => many.forSession(sessionId),
    forWorktree: async (path) => {
      const opened = await many.forWorktree(path);
      if (opened.repo.name !== name) throw new TallyError(`${path} is in ${opened.repo.name}, not ${name}; its address is ${repoAddress(opened.repo.name)}`);
      return opened;
    },
    forRead: ({ sessionId, repo }) => many.forRead(sessionId === undefined && repo === undefined ? { repo: name } : { sessionId, repo }),
    isOneOfMany: async () => false,
    listed: () => many.listed(),
  };
}

export async function finished(repo: Repo): Promise<Repo> {
  try {
    await finishPendingClose(repo);
  } catch (error: unknown) {
    if (error instanceof CloseUnfinished) process.stderr.write(`tally could not finish the close of cycle ${error.cycle} in ${repo.name}: ${error.reason}\n`);
    if (isWriting()) throw error;
  }
  return repo;
}

export function inSession(source: RepoSource, sessionId: string, body: (repo: Repo, session: Session) => Promise<CallToolResult>, cycle?: number): Promise<CallToolResult> {
  return attempt(async () => {
    const repo = await finished(await source.forSession(sessionId));
    const session = await getSession(repo, sessionId);
    if (cycle === undefined) return body(repo, session);
    return withKey(await body(await cycleView(repo, cycle), session), "cycle", cycle);
  });
}

const defaultLine = (name: string): string => `read from ${name}, the default repository; repo names another (repo_list lists them)`;

function withKey(result: CallToolResult, key: string, value: unknown): CallToolResult {
  const answer = result.structuredContent;
  if (result.isError === true || answer === undefined || key in answer) return result;
  const named = { ...answer, [key]: value };
  const asJson = jsonText(answer);
  const at = result.content.findIndex((part) => part.type === "text" && part.text === asJson);
  const content = at < 0 ? result.content : result.content.map((part, index) => (index === at ? { type: "text" as const, text: jsonText(named) } : part));
  return { ...result, content, structuredContent: named };
}

function namingTheDefault(result: CallToolResult, name: string): CallToolResult {
  const answer = result.structuredContent;
  if (result.isError === true || answer === undefined || "repo" in answer) return result;
  const named = { ...answer, repo: name };
  const asJson = jsonText(answer);
  const at = result.content.findIndex((part) => part.type === "text" && part.text === asJson);
  const content = at < 0 ? [...result.content, { type: "text" as const, text: defaultLine(name) }] : result.content.map((part, index) => (index === at ? { type: "text" as const, text: jsonText(named) } : part));
  return { ...result, content, structuredContent: named };
}

const isDefaultRead = async (source: RepoSource, where: Where): Promise<boolean> => where.sessionId === undefined && where.repo === undefined && (await source.isOneOfMany());

export function reading(source: RepoSource, where: Where, body: (repo: Repo) => Promise<CallToolResult>): Promise<CallToolResult> {
  return attempt(async () => {
    const repo = await finished(await source.forRead(where));
    const cycle = where.cycle;
    const result = cycle === undefined ? await body(repo) : withKey(await body(await cycleView(repo, cycle)), "cycle", cycle);
    return (await isDefaultRead(source, where)) ? namingTheDefault(result, repo.name) : result;
  });
}
