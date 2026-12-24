import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { TallyError } from "../errors.ts";
import { judgeNames, messageNames, trailersIfThere, trailersOfCommits, trailersOfRange, type NamedCommit } from "../ledger/trailers.ts";
import type { Ledger } from "../schema/ledger.ts";
import type { Track } from "../schema/config.ts";
import { Records, type Repo } from "../store/records.ts";
import { statePath } from "./paths.ts";
import { assertTrailersWritable, saidOf, type Said } from "./trailer-guard.ts";

export const NAME_EACH = "or end each commit's message with a trailer that names a planned task (Task: MILESTONE:TASK)";
export const TIP_ON_TASK = "a landing that checks its tip only is recorded on a task: give the landing its milestone and task";
export const UNDER_ON_TASK = "under is recorded on a task: give the landing its milestone and task";

export const ownCommits = (repo: Repo, branch: string): string[] => ["--right-only", "--cherry-pick", "--no-merges", `${repo.config.mainBranch}...refs/heads/${branch}`];

export const branchNames = (repo: Repo, branch: string): Promise<NamedCommit[]> => trailersIfThere(repo.root, ownCommits(repo, branch));

export async function fileNames(repo: Repo, file: string): Promise<string[]> {
  return messageNames(repo.root, file);
}

async function namesOfMessage(repo: Repo, message: string): Promise<string[]> {
  const file = statePath(repo, "landing", `names-${randomUUID().slice(0, 8)}.txt`);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, message);
  try {
    return await fileNames(repo, file);
  } finally {
    await rm(file, { force: true });
  }
}

function fault(ledger: Ledger, one: Said): string | undefined {
  const verdict = judgeNames(ledger, one.names);
  if (verdict.kind === "tasks") return undefined;
  if (verdict.kind === "none") return `${one.said} names no task`;
  if (verdict.kind === "other") return `${one.said} names other, not a task`;
  return `${one.said}: ${verdict.why}`;
}

function assertAllNamed(ledger: Ledger, said: readonly Said[], refusal: string): void {
  const all = said.length === 0 ? ["it brings no commit"] : said.flatMap((one) => fault(ledger, one) ?? []);
  if (all.length > 0) throw new TallyError(`${refusal}, ${NAME_EACH}: ${all.join("; ")}`);
}

export interface Landing {
  track: string;
  targeted: boolean;
  check?: "each" | "tip" | undefined;
  under?: readonly string[] | undefined;
}

const refusalOf = (landing: Landing): string | undefined => {
  if (landing.targeted) return undefined;
  return landing.check === "tip" ? TIP_ON_TASK : landing.under === undefined ? undefined : UNDER_ON_TASK;
};

const NO_LEDGER: Ledger = { schema: 1, baseline: "-------", milestones: [], other: [] };

const ledgerIfNamed = async (repo: Repo, said: readonly Said[]): Promise<Ledger> => (said.some((one) => one.names.length > 0) ? new Records(repo).readLedger() : NO_LEDGER);

async function assertLandingTrailers(repo: Repo, landing: Landing, said: readonly Said[]): Promise<void> {
  const ledger = await ledgerIfNamed(repo, said);
  assertTrailersWritable(repo, ledger, landing.track, said);
  const refusal = refusalOf(landing);
  if (refusal !== undefined) assertAllNamed(ledger, said, refusal);
}

export async function checkJoinTrailers(repo: Repo, track: Track, landing: Landing, message: string | undefined): Promise<void> {
  const commits = (await branchNames(repo, track.branch)).reverse().map(saidOf);
  const fresh = message === undefined ? [] : [{ said: `the new commit '${message.split("\n", 1)[0] ?? ""}'`, names: await namesOfMessage(repo, message) }];
  await assertLandingTrailers(repo, landing, [...commits, ...fresh]);
}

export async function checkTurnTrailers(repo: Repo, landing: Landing, commits: readonly string[]): Promise<void> {
  if (commits.length === 0) return;
  const said = (await trailersOfCommits(repo.root, commits)).map(saidOf);
  await assertLandingTrailers(repo, landing, said);
}

export async function checkDirectTrailers(repo: Repo, track: Track, messageFile: string | undefined): Promise<void> {
  const commits = (await branchNames(repo, track.branch)).reverse().map(saidOf);
  const fresh = messageFile === undefined ? [] : [{ said: "the new commit", names: await fileNames(repo, messageFile) }];
  const said = [...commits, ...fresh];
  assertTrailersWritable(repo, await ledgerIfNamed(repo, said), track.name, said);
}

export async function checkLandingTrailers(repo: Repo, track: Track, cwd: string, range: string): Promise<void> {
  const said = (await trailersOfRange(cwd, [range])).reverse().map(saidOf);
  assertTrailersWritable(repo, await ledgerIfNamed(repo, said), track.name, said);
}
