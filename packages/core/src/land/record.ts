import { TallyError, messageOf } from "../errors.ts";
import { resolveOnMain } from "../git/refs.ts";
import { SHORT, findMilestone, findTask, knownCommits } from "../ledger/items.ts";
import { assertLandable, land, type LandInput } from "../ledger/ops.ts";
import { refOf } from "../ledger/refs.ts";
import { waitersOn, type Waiter } from "../ledger/waits.ts";
import { TALLY, tellWaiters } from "../records/tell.ts";
import { commitRecords } from "../records/commit.ts";
import type { Deferred, Ledger } from "../schema/ledger.ts";
import { releaseLanded, type Claim } from "../state/claims.ts";
import { assertMayWrite, type Session } from "../state/sessions.ts";
import { Records, type Repo } from "../store/records.ts";
import type { Landed } from "./run.ts";

export interface LandingTarget {
  milestone: string;
  task: string;
  deferred?: readonly Deferred[] | undefined;
  checked?: "tip" | undefined;
  under?: readonly string[] | undefined;
  add?: boolean | undefined;
}

export async function assertTargetLandable(repo: Repo, target: LandingTarget | undefined): Promise<void> {
  if (target !== undefined) assertLandable(await new Records(repo).readLedger(), target);
}

export async function assertTargetWritable(repo: Repo, session: Session, target: Pick<LandingTarget, "milestone" | "task"> | undefined): Promise<void> {
  if (target === undefined) return;
  const ledger = await new Records(repo).readLedger();
  const task = ledger.milestones.find((one) => one.id === target.milestone)?.tasks.find((one) => one.id === target.task);
  if (task !== undefined) assertMayWrite(repo, session, task.track);
}

export interface RecordedTask {
  message: string;
  released: Claim | null;
  problem?: string;
}

export interface LandingRecord {
  recorded: boolean;
  message: string;
  commit: string | null;
  problem?: string;
}

export function landingTarget(milestone: string | undefined, task: string | undefined): LandingTarget | undefined {
  if (milestone === undefined && task === undefined) return undefined;
  if (milestone === undefined || task === undefined) throw new TallyError("a landing records a task from both its milestone and its task", 2);
  return { milestone, task };
}

function scoped(repo: Repo, session: Session, ledger: Ledger, input: LandInput): LandInput {
  const track = findTask(findMilestone(ledger, input.milestone), input.task)?.track ?? input.track ?? session.track;
  assertMayWrite(repo, session, track);
  return { ...input, track };
}

async function releasing(repo: Repo, input: LandInput): Promise<Omit<RecordedTask, "message">> {
  try {
    return { released: await releaseLanded(repo, input.milestone, input.task) };
  } catch (error: unknown) {
    return { released: null, problem: `its claim is still held: ${messageOf(error)}` };
  }
}

function tellingWaiters(repo: Repo, input: LandInput, waiters: readonly Waiter[], session: Session | undefined): Promise<string | undefined> {
  const from = { track: session?.track ?? input.track ?? repo.config.mainBranch, agent: session?.agent ?? TALLY };
  const ref = refOf(input.milestone, input.task);
  return tellWaiters(repo, from, waiters, {
    ref,
    text: async (labels) => {
      const commit = await resolveOnMain(repo.root, repo.config.mainBranch)(input.commit);
      return `${ref} landed at ${commit}; ${labels.join(", ")} no longer wait${labels.length === 1 ? "s" : ""} on it`;
    },
  });
}

export async function recordTask(repo: Repo, input: LandInput, session?: Session, now = new Date()): Promise<RecordedTask> {
  const records = new Records(repo);
  const scopedInput = session === undefined ? input : scoped(repo, session, await records.readLedger(), input);
  const allowed = { ...scopedInput, at: now.toISOString() };
  let waiters: Waiter[] = [];
  const message = await records.update((ledger) => {
    waiters = waitersOn(ledger, refOf(allowed.milestone, allowed.task));
    return land(ledger, allowed, resolveOnMain(repo.root, repo.config.mainBranch));
  });
  const untold = await tellingWaiters(repo, allowed, waiters, session);
  const { released, problem } = await releasing(repo, input);
  const problems = [problem, untold].filter((one): one is string => one !== undefined);
  return { message, released, ...(problems.length === 0 ? {} : { problem: problems.join("; ") }) };
}

export async function recordLanding(repo: Repo, landed: Landed, target: LandingTarget, session?: Session): Promise<LandingRecord> {
  const { milestone, task, deferred, checked, under, add } = target;
  const { track, head, commits } = landed;
  if (commits.length === 0) return { recorded: false, message: `nothing new landed, so ${milestone} '${task}' is not recorded`, commit: null };
  try {
    const { message, problem } = await recordTask(repo, { milestone, task, track, commit: head, also: commits.slice(0, -1), deferred, ...(checked === undefined ? {} : { checked }), ...(under === undefined ? {} : { under }), ...(add === true ? { add } : {}) }, session);
    return { recorded: true, message, commit: await commitRecords(repo, message), ...(problem === undefined ? {} : { problem }) };
  } catch (error: unknown) {
    return { recorded: false, message: `landed at ${head}, but recording ${milestone} '${task}' failed: ${messageOf(error)}; finish it with tally task land ${milestone} '${task}' ${head}${checked === "tip" ? " --checked tip" : ""}`, commit: null };
  }
}

const shortOf = (commit: string): string => commit.slice(0, SHORT);

export function unseenOf(ledger: Ledger, input: LandInput, own: ReadonlySet<string>): LandInput | undefined {
  const known = knownCommits(ledger);
  const kept = [...(input.also ?? []), input.commit].filter((commit) => !known.has(shortOf(commit)) || own.has(shortOf(commit)));
  const newest = kept.at(-1);
  return newest === undefined ? undefined : { ...input, commit: newest, also: kept.slice(0, -1) };
}

export interface RecordedUnseen extends RecordedTask {
  commits: string[];
}

export async function recordUnseen(repo: Repo, input: LandInput, own: ReadonlySet<string>, now = new Date()): Promise<RecordedUnseen | undefined> {
  const records = new Records(repo);
  let waiters: Waiter[] = [];
  let unseen: LandInput | undefined;
  const message = await records.locked(async () => {
    const ledger = await records.readLedger();
    unseen = unseenOf(ledger, input, own);
    if (unseen === undefined) return undefined;
    waiters = waitersOn(ledger, refOf(unseen.milestone, unseen.task));
    const changed = await land(ledger, { ...unseen, at: now.toISOString() }, resolveOnMain(repo.root, repo.config.mainBranch));
    await records.writeLedger(changed.ledger);
    return changed.message;
  });
  if (message === undefined || unseen === undefined) return undefined;
  const untold = await tellingWaiters(repo, unseen, waiters, undefined);
  const { released, problem } = await releasing(repo, unseen);
  const problems = [problem, untold].filter((one): one is string => one !== undefined);
  return { message, released, commits: [...(unseen.also ?? []), unseen.commit].map(shortOf), ...(problems.length === 0 ? {} : { problem: problems.join("; ") }) };
}
