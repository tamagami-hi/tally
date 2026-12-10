import { messageOf, namedList } from "../errors.ts";
import { gitMust } from "../git/run.ts";
import { statusEntries } from "../git/status.ts";
import { worktreeOf } from "../land/paths.ts";
import { isActive, queueFile } from "../land/queue.ts";
import { noteFrom } from "../records/notes.ts";
import type { OpenedTrack } from "../schema/tracks.ts";
import { listClaims } from "../state/claims.ts";
import { markFailed, markTold, readRest } from "../state/rest.ts";
import { listSessions } from "../state/sessions.ts";
import { Records, type Repo } from "../store/records.ts";
import { CloseBusy } from "../cycles/finish.ts";
import { closeOpened, diskOf, type CloseOptions, type DiskOptions, type TrackClosed } from "./close.ts";
import { failedNote, failedProblem, isDue } from "./idle-failed.ts";
import { isOpen, isPresent, readTracks } from "./file.ts";
import type { Skipped } from "./keep.ts";

export interface IdleResult {
  closed: string[];
  problems: string[];
}

export const DEFAULT_WORKTREE_IDLE_MINUTES = 60;

const MS_PER_MINUTE = 60_000;
const CLOSED_FOLDER_NOTE = ".temp/closed";
const TALLY = "tally";

const latest = (times: readonly (string | undefined)[]): number => Math.max(...times.flatMap((time) => (time === undefined ? [] : [Date.parse(time)])));

async function isLanded(repo: Repo, name: string): Promise<boolean> {
  const tasks = (await new Records(repo).readLedger()).milestones.flatMap((milestone) => milestone.tasks).filter((task) => task.track === name);
  return tasks.length > 0 && tasks.every((task) => task.status === "landed");
}

async function isBusy(repo: Repo, tracks: readonly OpenedTrack[], name: string): Promise<boolean> {
  const hasSession = (await listSessions(repo)).some((session) => session.track === name);
  const hasClaim = (await listClaims(repo)).some((claim) => claim.track === name);
  const isQueued = (await queueFile(repo).read()).tickets.some((ticket) => ticket.track === name && isActive(ticket));
  return hasSession || hasClaim || isQueued || tracks.some((one) => one.parent === name && isOpen(one));
}

async function restedSince(repo: Repo, track: OpenedTrack): Promise<number> {
  const landings = (await queueFile(repo).read()).tickets.filter((ticket) => ticket.track === track.name && ticket.state === "landed").map((ticket) => ticket.endedAt);
  return latest([track.openedAt, (await readRest(repo, track.name)).endedAt, ...landings]);
}

async function uncommitted(tree: string): Promise<string[]> {
  return (await statusEntries(tree)).map((entry) => entry.path);
}

async function tell(repo: Repo, track: OpenedTrack, text: string, now: Date): Promise<void> {
  const reader = track.parent !== undefined && repo.config.tracks.some((one) => one.name === track.parent) ? track.parent : repo.config.mainBranch;
  await noteFrom(repo, { track: repo.config.mainBranch, agent: TALLY }, { to: [reader], kind: "heads-up", text }, now);
}

function skippedSaid(skipped: Skipped | undefined): string {
  if (skipped === undefined) return "";
  const more = skipped.total > skipped.paths.length ? ` and ${skipped.total - skipped.paths.length} more` : "";
  return ` ${skipped.total} ${skipped.total === 1 ? "entry was" : "entries were"} not kept, as tally keeps only files, folders and links: ${skipped.paths.join(", ")}${more}.`;
}

function keptSaid(closed: TrackClosed, name: string): string {
  const notes = closed.kept === undefined ? "" : ` Its notes are in ${CLOSED_FOLDER_NOTE}/${closed.kept.split("/").at(-1) ?? name}.`;
  const leftOut = closed.leftOut === undefined ? "" : ` The temporary folder ${closed.leftOut} (commands.tmpdir) was left out.`;
  const unchecked = closed.unchecked === undefined ? "" : ` ${closed.unchecked.charAt(0).toUpperCase()}${closed.unchecked.slice(1)}.`;
  return `${notes}${skippedSaid(closed.skipped)}${leftOut}${unchecked}`;
}

async function closeOne(repo: Repo, tracks: readonly OpenedTrack[], track: OpenedTrack, now: Date, options: IdleOptions): Promise<TrackClosed | false> {
  const { name } = track;
  if (!(await isLanded(repo, name)) || (await isBusy(repo, tracks, name))) return false;
  const ahead = Number(await gitMust(repo.root, ["rev-list", "--count", `${repo.config.mainBranch}..${track.branch}`]));
  if (ahead > 0) return false;
  const since = await restedSince(repo, track);
  const idleFor = Math.floor((now.getTime() - since) / MS_PER_MINUTE);
  if (idleFor < (repo.config.worktrees?.idleMinutes ?? DEFAULT_WORKTREE_IDLE_MINUTES)) return false;
  const tree = worktreeOf(repo, track);
  const files = (await isPresent(tree)) ? await uncommitted(tree) : [];
  if (files.length > 0) {
    const text = `track ${name} is landed and idle, but its worktree holds uncommitted files: ${namedList([...files].sort(), 10)}; commit them, delete them, or close the track yourself`;
    if ((await readRest(repo, name)).told !== text) {
      await tell(repo, track, text, now);
      await markTold(repo, name, text);
    }
    return false;
  }
  if (!isDue((await readRest(repo, name)).failed, now)) return false;
  const closed = await attempted(repo, track, { by: { track: repo.config.mainBranch, agent: TALLY }, now, why: `landed, and idle since ${new Date(since).toISOString()}`, ...diskOf(options) });
  if (closed === undefined) return false;
  await tell(repo, track, `track ${name} was closed: its work is on main and it sat idle for ${idleFor} minutes.${keptSaid(closed, name)}`, now);
  return closed;
}

const isStillOpen = async (repo: Repo, name: string): Promise<boolean> => (await readTracks(repo.recordsDir)).tracks.some((one) => one.name === name && isOpen(one));

async function attempted(repo: Repo, track: OpenedTrack, options: CloseOptions & { now: Date }): Promise<TrackClosed | undefined> {
  try {
    return await closeOpened(repo, track.name, options);
  } catch (error: unknown) {
    if (error instanceof CloseBusy || !(await isStillOpen(repo, track.name))) throw error;
    const failed = await markFailed(repo, track.name, messageOf(error), options.now);
    const note = failedNote(track.name, failed);
    if (note !== undefined) await tell(repo, track, note, options.now);
    return undefined;
  }
}

async function standing(repo: Repo, name: string): Promise<string[]> {
  const { failed } = await readRest(repo, name);
  return failed === undefined ? [] : [failedProblem(name, failed)];
}

export type IdleOptions = DiskOptions;

async function passOver(repo: Repo, tracks: readonly OpenedTrack[], track: OpenedTrack, now: Date, options: IdleOptions): Promise<IdleResult> {
  const problem = (error: unknown): string => `${track.name}: ${messageOf(error)}`;
  const outcome = await closeOne(repo, tracks, track, now, options).catch(problem);
  if (typeof outcome === "object") return { closed: [track.name], problems: outcome.unchecked === undefined ? [] : [`${track.name}: ${outcome.unchecked}`] };
  const before = typeof outcome === "string" ? [outcome] : [];
  const failed = await standing(repo, track.name).catch((error: unknown) => [problem(error)]);
  return { closed: [], problems: [...before, ...failed] };
}

export async function closeIdleTracks(repo: Repo, now = new Date(), options: IdleOptions = {}): Promise<IdleResult> {
  if (repo.config.worktrees?.keep === true) return { closed: [], problems: [] };
  const tracks = (await readTracks(repo.recordsDir)).tracks.filter(isOpen);
  const passes: IdleResult[] = [];
  for (const track of tracks) passes.push(await passOver(repo, tracks, track, now, options));
  return { closed: passes.flatMap((pass) => pass.closed), problems: [...new Set(passes.flatMap((pass) => pass.problems))] };
}
