import { messageOf } from "../errors.ts";
import { resolveOnMain } from "../git/refs.ts";
import { SHORT, knownCommits } from "../ledger/items.ts";
import { other } from "../ledger/ops.ts";
import { judgeNames, type NamedCommit } from "../ledger/trailers.ts";
import { recordUnseen } from "../land/record.ts";
import { keepsContextAsRecords } from "../schema/config.ts";
import type { Ledger } from "../schema/ledger.ts";
import { Records, type Repo } from "../store/records.ts";
import { COMMITS_SESSION, logActivity } from "./activity.ts";
import { cutWhole } from "./cut.ts";
import { TALLY } from "./tell.ts";

export type Plan = { kind: "task"; milestone: string; task: string; commits: string[] } | { kind: "other"; commit: string; subject: string };

export interface Planned {
  plans: Plan[];
  taken: number;
  left: number;
  more: boolean;
}

export interface Extra {
  checked?: "tip" | undefined;
  under?: readonly string[] | undefined;
}

export interface RecordedPlans {
  messages: string[];
  problems: string[];
}

interface Done {
  message: string;
  commits: string[];
  problem?: string;
}

const MOST_TARGET = 120;
const NO_SUBJECT = "(no subject)";

const shortOf = (commit: string): string => commit.slice(0, SHORT);

function withCommit(plans: readonly Plan[], milestone: string, task: string, commit: string): Plan[] {
  const held = plans.findIndex((plan) => plan.kind === "task" && plan.milestone === milestone && plan.task === task);
  if (held === -1) return [...plans, { kind: "task", milestone, task, commits: [commit] }];
  return plans.map((plan, index) => (index === held && plan.kind === "task" ? { ...plan, commits: [...plan.commits, commit] } : plan));
}

export function plansOf(ledger: Ledger, named: readonly NamedCommit[], most = Number.POSITIVE_INFINITY): Planned {
  const known = knownCommits(ledger);
  let planned: Planned = { plans: [], taken: 0, left: 0, more: false };
  for (const one of named) {
    if (known.has(shortOf(one.commit))) continue;
    const verdict = judgeNames(ledger, one.names);
    if (verdict.kind === "none") continue;
    if (verdict.kind === "left") {
      planned = { ...planned, left: planned.left + 1 };
      continue;
    }
    if (planned.taken >= most) return { ...planned, more: true };
    const plans = verdict.kind === "other" ? [...planned.plans, { kind: "other" as const, commit: one.commit, subject: one.subject }] : verdict.refs.reduce((sum, ref) => withCommit(sum, ref.milestone, ref.task, one.commit), planned.plans);
    planned = { ...planned, plans, taken: planned.taken + 1 };
  }
  return planned;
}

async function recordOther(repo: Repo, commit: string, subject: string, own: ReadonlySet<string>): Promise<Done | undefined> {
  const records = new Records(repo);
  return records.locked(async () => {
    const ledger = await records.readLedger();
    if (knownCommits(ledger).has(shortOf(commit)) && !own.has(shortOf(commit))) return undefined;
    const changed = await other(ledger, { commit, note: subject === "" ? NO_SUBJECT : subject }, resolveOnMain(repo.root, repo.config.mainBranch));
    await records.writeLedger(changed.ledger);
    return { message: changed.message, commits: [shortOf(commit)] };
  });
}

async function recordPlan(repo: Repo, plan: Plan, extra: Extra, own: ReadonlySet<string>, now: Date): Promise<Done | undefined> {
  if (plan.kind === "other") return recordOther(repo, plan.commit, plan.subject, own);
  const newest = plan.commits.at(-1) ?? "";
  const input = { milestone: plan.milestone, task: plan.task, commit: newest, also: plan.commits.slice(0, -1), ...(extra.checked === undefined ? {} : { checked: extra.checked }), ...(extra.under === undefined ? {} : { under: [...extra.under] }) };
  return recordUnseen(repo, input, own, now);
}

function eventOf(plan: Plan, done: Done): { verb: string; target: string } {
  if (plan.kind === "other") return { verb: "task_other", target: `${plan.commit}, other` };
  const commits = [...done.commits].reverse().join(" ");
  return { verb: "task_land", target: cutWhole(`${plan.milestone} / ${plan.task}, ${commits}`, MOST_TARGET) };
}

const described = (plan: Plan): string => (plan.kind === "other" ? `${plan.commit} as other` : `${plan.milestone} '${plan.task}' at ${plan.commits.join(", ")}`);

async function logged(repo: Repo, plan: Plan, done: Done, now: Date): Promise<string | undefined> {
  if (!keepsContextAsRecords(repo.config)) return undefined;
  try {
    await logActivity(repo, { session: COMMITS_SESSION, track: repo.config.mainBranch, agent: TALLY, ...eventOf(plan, done) }, now);
    return undefined;
  } catch (error: unknown) {
    return `the activity log was not written for ${described(plan)}: ${messageOf(error)}`;
  }
}

export async function recordPlans(repo: Repo, plans: readonly Plan[], extra: Extra = {}, now = new Date()): Promise<RecordedPlans> {
  let own: ReadonlySet<string> = new Set();
  let recorded: RecordedPlans = { messages: [], problems: [] };
  for (const plan of plans) {
    try {
      const done = await recordPlan(repo, plan, extra, own, now);
      if (done === undefined) continue;
      own = new Set([...own, ...done.commits]);
      const unlogged = await logged(repo, plan, done, now);
      const problems = [done.problem, unlogged].filter((one): one is string => one !== undefined);
      recorded = { messages: [...recorded.messages, done.message], problems: [...recorded.problems, ...problems] };
    } catch (error: unknown) {
      recorded = { ...recorded, problems: [...recorded.problems, `${described(plan)} was not recorded: ${messageOf(error)}`] };
    }
  }
  return recorded;
}
