import { isAbsolute, join } from "node:path";
import { TallyError } from "../errors.ts";
import { OWN_COMMIT, gitMust, gitOut } from "../git/run.ts";
import { isUnder, normalPath, worktreeOf } from "../land/paths.ts";
import { writeRunner } from "../land/runner.ts";
import { commitRecords } from "../records/commit.ts";
import { REPO_NAME } from "../repos/name.ts";
import type { Track } from "../schema/config.ts";
import { DEFAULT_WORKTREE_ROOT, TRACK_BRANCH_PREFIX, type OpenedTrack } from "../schema/tracks.ts";
import { openScratch } from "../state/scratch.ts";
import { isOperator, type Session } from "../state/sessions.ts";
import { reopenRepo, type Repo } from "../store/records.ts";
import { changeTracks, isPresent } from "./file.ts";

const TALLY_FOLDER = "tally";

export interface OpenTrackInput {
  name: string;
  purpose: string;
  parent?: string;
  on?: string;
  paths?: readonly string[];
}

export interface TrackOpened {
  track: OpenedTrack;
  runner: string;
  scratch: string;
  commit: string | null;
}

const PATTERN = "*";

const leavesWorktree = (given: string): boolean => {
  const path = given.trim();
  return isAbsolute(path) || path.split("/").includes("..");
};

function assertRelative(paths: readonly string[]): void {
  const outside = paths.find(leavesWorktree);
  if (outside !== undefined) throw new TallyError(`a track's paths are relative to its worktree: ${outside}`);
}

export function trackPaths(paths: readonly string[]): string[] {
  assertRelative(paths);
  const pattern = paths.find((path) => path.includes(PATTERN));
  if (pattern !== undefined) throw new TallyError(`a track's paths are folders and files, not patterns; name the folder: ${pattern}`);
  const whole = paths.find((path) => normalPath(path) === "");
  if (whole !== undefined) throw new TallyError(`'${whole}' names the whole worktree; leave paths out for a track that may land any file`);
  return [...new Set(paths.map(normalPath))];
}

function checkedInput(input: OpenTrackInput): void {
  if (!REPO_NAME.test(input.name)) throw new TallyError(`a track's name is lowercase letters, digits, - and _, and starts with a letter or a digit: '${input.name}'`);
  if (input.name === TALLY_FOLDER) throw new TallyError(`the name ${TALLY_FOLDER} is tally's own folder under .temp/; pick another name`);
  if (input.purpose.trim() === "") throw new TallyError("a track needs a purpose: say in a line what it is for");
}

function baseFor(repo: Repo, session: Session, on: string | undefined): Track | undefined {
  if (on === undefined) return undefined;
  if (!isOperator(repo, session) && on !== session.track) throw new TallyError(`session ${session.id} is bound to track ${session.track} and may open a track only on ${session.track}, not on ${on}`);
  const base = repo.config.tracks.find((track) => track.name === on);
  if (base === undefined) throw new TallyError(`no open track '${on}' to stand on; the tracks are ${repo.config.tracks.map((track) => track.name).join(", ") || "none"}`);
  return base;
}

function parentFor(repo: Repo, session: Session, asked: string | undefined): string | undefined {
  if (isOperator(repo, session)) return asked;
  if (asked !== undefined && asked !== session.track) throw new TallyError(`session ${session.id} is bound to track ${session.track} and may open only a child of ${session.track}, not of ${asked}`);
  return session.track;
}

async function assertFree(repo: Repo, track: Pick<OpenedTrack, "name" | "branch" | "parent">, folder: string): Promise<void> {
  const { name, branch, parent } = track;
  const known = (await reopenRepo(repo)).config.tracks.map((one) => one.name);
  const tracks = known.length === 0 ? "none" : known.join(", ");
  if (name === repo.config.mainBranch) throw new TallyError(`the name ${name} is the main branch's; pick another name`);
  if (known.includes(name)) throw new TallyError(`the name ${name} is taken; the tracks are ${tracks}`);
  if (parent !== undefined && !known.includes(parent)) throw new TallyError(`no track '${parent}' to be the parent of ${name}; the tracks are ${tracks}`);
  if ((await gitOut(repo.root, ["rev-parse", "--verify", "-q", `refs/heads/${branch}`])) !== null) throw new TallyError(`the branch ${branch} already exists; delete it, or pick another name`);
  if (await isPresent(folder)) throw new TallyError(`${folder} already exists; move it away, or pick another name`);
}

export function assertWithinParent(repo: Repo, name: string, parent: string | undefined, asked: readonly string[]): void {
  const allowed = repo.config.tracks.find((track) => track.name === parent)?.paths;
  if (allowed === undefined || allowed.length === 0) return;
  const wider = asked.find((path) => !isUnder(allowed, path));
  if (wider !== undefined) throw new TallyError(`track ${parent ?? ""} may land only ${allowed.map(normalPath).join(", ")}, so its child ${name} cannot land ${normalPath(wider)}`);
}

function pathsFor(repo: Repo, name: string, parent: string | undefined, asked: readonly string[] | undefined): readonly string[] | undefined {
  const allowed = repo.config.tracks.find((track) => track.name === parent)?.paths;
  if (allowed === undefined || allowed.length === 0) return asked;
  if (asked === undefined) return [...new Set(allowed.map(normalPath))];
  assertWithinParent(repo, name, parent, asked);
  return asked;
}

async function undone(repo: Repo, branch: string, folder: string): Promise<void> {
  if (await isPresent(folder)) await gitOut(repo.root, ["worktree", "remove", "--force", folder]);
  await gitOut(repo.root, ["branch", "--quiet", "-D", branch]);
}

export async function openTrack(repo: Repo, session: Session, input: OpenTrackInput, now = new Date()): Promise<TrackOpened> {
  checkedInput(input);
  const asked = input.paths === undefined || input.paths.length === 0 ? undefined : trackPaths(input.paths);
  const current = await reopenRepo(repo);
  const base = baseFor(current, session, input.on);
  const parent = parentFor(repo, session, input.parent);
  const paths = pathsFor(current, input.name, parent, asked);
  const record: OpenedTrack = {
    name: input.name,
    branch: `${TRACK_BRANCH_PREFIX}${input.name}`,
    worktree: join(repo.config.worktreeRoot ?? DEFAULT_WORKTREE_ROOT, input.name),
    ...(parent === undefined ? {} : { parent }),
    ...(base === undefined ? {} : { on: base.name }),
    purpose: input.purpose,
    ...(paths === undefined ? {} : { paths: [...paths] }),
    openedBy: { track: session.track, agent: session.agent },
    openedAt: now.toISOString(),
  };
  const folder = worktreeOf(repo, record);
  const runner = await changeTracks(repo.recordsDir, async (file) => {
    await assertFree(repo, record, folder);
    await gitMust(repo.root, [...OWN_COMMIT, "worktree", "add", "--quiet", "-b", record.branch, folder, base === undefined ? repo.config.mainBranch : `refs/heads/${base.branch}`]);
    try {
      const written = await writeRunner(repo, folder, record.name);
      return { file: { ...file, tracks: [...file.tracks, record] }, result: written };
    } catch (error: unknown) {
      await undone(repo, record.branch, folder);
      throw error;
    }
  });
  const commit = await commitRecords(repo, `track ${record.name} opened by ${session.agent}`);
  return { track: { ...record, worktree: folder }, runner, scratch: await openScratch(folder, record.name), commit };
}
