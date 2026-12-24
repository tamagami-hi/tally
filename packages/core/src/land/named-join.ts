import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { TallyError } from "../errors.ts";
import { gitOut } from "../git/run.ts";
import { judgeNames, messageNames, trailersOfRange, type NamedCommit } from "../ledger/trailers.ts";
import type { Ledger } from "../schema/ledger.ts";
import type { Track } from "../schema/config.ts";
import { Records, type Repo } from "../store/records.ts";
import { statePath } from "./paths.ts";

export const NAME_EACH = "or end each commit's message with a trailer that names a planned task (Task: MILESTONE:TASK)";

export const ownCommits = (repo: Repo, branch: string): string[] => ["--right-only", "--cherry-pick", "--no-merges", `${repo.config.mainBranch}...refs/heads/${branch}`];

export async function branchNames(repo: Repo, branch: string): Promise<NamedCommit[]> {
  if ((await gitOut(repo.root, ["rev-parse", "--verify", "-q", `refs/heads/${branch}`])) === null) return [];
  return trailersOfRange(repo.root, ownCommits(repo, branch));
}

async function namesOfMessage(repo: Repo, message: string): Promise<string[]> {
  const file = statePath(repo, "landing", `names-${randomUUID().slice(0, 8)}.txt`);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, message);
  try {
    return await messageNames(repo.root, file);
  } finally {
    await rm(file, { force: true });
  }
}

function fault(ledger: Ledger, said: string, names: readonly string[]): string | undefined {
  const verdict = judgeNames(ledger, names);
  if (verdict.kind === "tasks") return undefined;
  if (verdict.kind === "none") return `${said} names no task`;
  if (verdict.kind === "other") return `${said} names other, not a task`;
  return `${said}: ${verdict.why}`;
}

export async function assertNamedAtJoin(repo: Repo, track: Track, message: string | undefined, refusal: string): Promise<void> {
  const ledger = await new Records(repo).readLedger();
  const commits = (await branchNames(repo, track.branch)).reverse();
  const faults = commits.flatMap((one) => fault(ledger, `${one.commit} '${one.subject}'`, one.names) ?? []);
  const fresh = message === undefined ? undefined : fault(ledger, `the new commit '${message.split("\n", 1)[0] ?? ""}'`, await namesOfMessage(repo, message));
  const all = commits.length === 0 && message === undefined ? ["it brings no commit"] : [...faults, ...(fresh === undefined ? [] : [fresh])];
  if (all.length > 0) throw new TallyError(`${refusal}, ${NAME_EACH}: ${all.join("; ")}`);
}
