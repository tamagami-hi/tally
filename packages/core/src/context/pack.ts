import { waitsOf } from "../ledger/waits.ts";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { readReviews, reviewsOf } from "../records/reviews.ts";
import { TallyError } from "../errors.ts";
import { findMilestone, taskIn } from "../ledger/items.ts";
import { refOf } from "../ledger/refs.ts";
import { builtTasks, type Built } from "../status/built.ts";
import type { RowTask } from "../status/summary.ts";
import { listEvidence, type RunRecord } from "../records/evidence.ts";
import { readHandoff, type Handoff } from "../records/handoffs.ts";
import { keepsContextAsRecords } from "../schema/config.ts";
import type { Ledger, Milestone, Task } from "../schema/ledger.ts";
import { listClaims, type Claim } from "../state/claims.ts";
import { listLocks, type HeldLock } from "../state/locks.ts";
import { isOperator, listSessions, type Session } from "../state/sessions.ts";
import { openQuestions } from "../status/questions.ts";
import { ownersOf } from "../status/summary.ts";
import type { Repo } from "../store/records.ts";
import { Records } from "../store/records.ts";
import { overview, type Live } from "./overview.ts";
import { projectFromRecords } from "./records-pack.ts";

export type Level = "project" | "track" | "milestone" | "task";

export interface PackInput {
  level: Level;
  track?: string;
  milestone?: string;
  task?: string;
  session?: Session;
}

const NEEDS_TRACK = "a track pack needs the track";

function packTrack(repo: Repo, input: PackInput): string {
  if (input.track !== undefined) return input.track;
  if (input.session === undefined) throw new TallyError(NEEDS_TRACK);
  if (isOperator(repo, input.session)) throw new TallyError(`${NEEDS_TRACK}: this session is an operator's, on ${repo.config.mainBranch}; give track`);
  return input.session.track;
}

export interface Pack {
  level: Level;
  parts: Record<string, unknown>;
  text: string;
}

async function optional(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch {
    return null;
  }
}

function tasksOf(ledger: Ledger, track: string): { milestone: string; task: Task }[] {
  return ledger.milestones.flatMap((m) => m.tasks.filter((t) => t.track === track).map((task) => ({ milestone: m.id, task })));
}

function stateOf(milestone: string, task: RowTask, claims: Claim[]): string {
  const claim = claims.find((c) => c.milestone === milestone && c.task === task.id);
  if (task.commit !== undefined) return `landed ${task.commit}`;
  if (task.built !== undefined) return `built at ${task.built.commit} on ${task.built.track}, not landed`;
  if (waitsOf(task).length > 0) return `waits for ${waitsOf(task).join("; ")}`;
  return claim !== undefined ? `claimed by ${claim.agent} since ${claim.since}` : "planned";
}

const taskLine = (milestone: string, task: RowTask, claims: Claim[]): string => `- ${milestone} / ${task.id}: ${stateOf(milestone, task, claims)}`;

const withTaskBuilt = (milestone: string, task: Task, built: ReadonlyMap<string, Built>): RowTask => {
  const one = built.get(refOf(milestone, task.id));
  return one === undefined ? task : { ...task, built: one };
};

export async function contextPack(repo: Repo, input: PackInput): Promise<Pack> {
  const ledger = await new Records(repo).readLedger();
  const claims = await listClaims(repo);
  const locks = await listLocks(repo);
  const sessions = await listSessions(repo);
  switch (input.level) {
    case "project":
      return project(repo, ledger, { claims, locks, sessions });
    case "track":
      return track(repo, ledger, packTrack(repo, input), claims, locks, sessions);
    case "milestone": {
      if (input.milestone === undefined) throw new TallyError("a milestone pack needs the milestone");
      const m = findMilestone(ledger, input.milestone);
      const built = await builtTasks(repo, ledger);
      return milestone(repo, { ...m, tasks: m.tasks.map((one) => withTaskBuilt(m.id, one, built)) }, claims);
    }
    case "task": {
      if (input.milestone === undefined || input.task === undefined) throw new TallyError("a task pack needs the milestone and the task");
      const m = findMilestone(ledger, input.milestone);
      const t = taskIn(m, input.task);
      return task(repo, m, withTaskBuilt(m.id, t, await builtTasks(repo, ledger)), claims);
    }
  }
}

async function project(repo: Repo, ledger: Ledger, live: Live): Promise<Pack> {
  if (keepsContextAsRecords(repo.config)) return projectFromRecords(repo, ledger, live);
  const rules = await optional(join(repo.root, "RULES.md"));
  const claude = await optional(join(repo.root, "CLAUDE.md"));
  const shared = overview(repo, ledger, live, await openQuestions(repo));
  const parts = { ...shared.parts, rules, claude };
  const text = [...shared.lines, "", rules === null ? "(no RULES.md)" : `## RULES.md\n\n${rules}`, "", claude === null ? "(no CLAUDE.md)" : `## CLAUDE.md\n\n${claude}`].join("\n");
  return { level: "project", parts, text };
}

async function track(repo: Repo, ledger: Ledger, name: string, claims: Claim[], locks: HeldLock[], sessions: Session[]): Promise<Pack> {
  const config = repo.config.tracks.find((t) => t.name === name);
  if (config === undefined && name !== repo.config.mainBranch) throw new TallyError(`no track '${name}'; known: ${[repo.config.mainBranch, ...repo.config.tracks.map((t) => t.name)].join(", ")}`);
  const tasks = tasksOf(ledger, name);
  const handoff: Handoff = await readHandoff(repo, name);
  const parts = { track: name, worktree: config?.worktree ?? ".", branch: config?.branch ?? repo.config.mainBranch, tasks, handoff, claims: claims.filter((c) => c.track === name), locks: locks.filter((l) => l.track === name), sessions: sessions.filter((s) => s.track === name) };
  const text = [
    `# Track ${name}`,
    "",
    `Worktree ${parts.worktree} on branch ${parts.branch}.`,
    "",
    "## Tasks",
    ...tasks.map(({ milestone, task }) => taskLine(milestone, task, claims)),
    "",
    "## Current hand-off",
    handoff.current === undefined ? "(none)" : [`From ${handoff.current.from} at ${handoff.current.at}${handoff.current.task === undefined ? "" : `, on ${handoff.current.task}`}:`, ...handoff.current.lines].join("\n"),
  ].join("\n");
  return { level: "track", parts, text };
}

async function milestone(repo: Repo, m: Milestone & { tasks: RowTask[] }, claims: Claim[]): Promise<Pack> {
  const evidence = await listEvidence(repo, m.id);
  const counts = Object.fromEntries(m.tasks.map((t) => [t.id, evidence.filter((e) => e.task === t.id).length]));
  const parts = { milestone: m, evidenceCounts: counts, claims: claims.filter((c) => c.milestone === m.id) };
  const text = [
    `# ${m.id} ${m.name} (stage ${m.stage}, track ${ownersOf(m)}${m.built === undefined ? "" : `, built ${m.built}`})`,
    "",
    ...m.tasks.map((t) => `${taskLine(m.id, t, claims)}; evidence records: ${counts[t.id] ?? 0}`),
  ].join("\n");
  return { level: "milestone", parts, text };
}

const waitedText = (record: RunRecord): string => (record.waited === undefined || record.waited === 0 ? "" : `, after ${record.waited}s in the line,`);

const evidenceLine = (e: RunRecord): string => `- ${e.kind} exit ${e.exit} in ${e.seconds}s${waitedText(e)} at ${e.started}: ${e.command.join(" ")}${e.summary === undefined ? "" : ` ${JSON.stringify(e.summary)}`}`;

async function task(repo: Repo, m: Milestone, t: RowTask, claims: Claim[]): Promise<Pack> {
  const evidence: RunRecord[] = await listEvidence(repo, m.id, t.id);
  const handoff = await readHandoff(repo, t.track);
  const reviews = reviewsOf((await readReviews(repo)).reviews, m.id, t.id).map(({ id, verdict, blocking, clearedBy }) => ({ id, verdict, blocking, ...(clearedBy === undefined ? {} : { clearedBy }) }));
  const parts = { milestone: { id: m.id, name: m.name, stage: m.stage }, task: t, evidence, reviews, handoff: handoff.current ?? null, claim: claims.find((c) => c.milestone === m.id && c.task === t.id) ?? null };
  const text = [
    `# ${m.id} / ${t.id} (track ${t.track})`,
    "",
    taskLine(m.id, t, claims),
    "",
    "## Evidence",
    ...(evidence.length === 0 ? ["(none yet)"] : evidence.map(evidenceLine)),
    "",
    "## Reviews",
    ...(reviews.length === 0 ? ["(none yet)"] : reviews.map((r) => `- ${r.id}: ${r.verdict}${r.blocking === 0 ? "" : `, ${r.blocking} blocking`}${r.clearedBy === undefined ? "" : `, cleared by ${r.clearedBy}`}`)),
    "",
    "## Hand-off",
    handoff.current === undefined ? "(none)" : handoff.current.lines.join("\n"),
  ].join("\n");
  return { level: "task", parts, text };
}
