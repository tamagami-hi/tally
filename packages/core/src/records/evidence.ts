import { randomUUID } from "node:crypto";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { TallyError, messageOf } from "../errors.ts";
import { findMilestone, findTask } from "../ledger/items.ts";
import type { Ledger } from "../schema/ledger.ts";
import { assertCurrent, type Repo } from "../store/records.ts";
import { readJson, writeJsonAtomic } from "../store/json.ts";
import { withLock } from "../store/lock.ts";
import { assertMayWrite, type Session } from "../state/sessions.ts";
import { commitRecords } from "./commit.ts";
import { keptFile, missingFile } from "./kept-file.ts";
import { safeName } from "./handoffs.ts";
import { assertStillPlanned } from "./still-planned.ts";
import { totalsOf } from "./totals.ts";
import type { Exact } from "../schema/kept.ts";

export const evidenceKinds = ["red", "green", "clippy", "fmt", "sweep", "coverage", "land", "evidence", "other"] as const;

export const runRecordSchema = z.looseObject({
  id: z.string().min(1),
  task: z.string().min(1),
  track: z.string().min(1),
  agent: z.string().min(1),
  kind: z.enum(evidenceKinds),
  command: z.array(z.string()).min(1),
  cwd: z.string().min(1),
  started: z.string(),
  seconds: z.number().nonnegative(),
  exit: z.number().int(),
  log: z.object({ path: z.string(), sha256: z.string().length(64), bytes: z.number().int().nonnegative() }).optional(),
  summary: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])).optional(),
  note: z.string().optional(),
  head: z.string().optional(),
  dirty: z.boolean().optional(),
  label: z.string().min(1).optional(),
  scope: z.string().min(1).optional(),
  trial: z.looseObject({ name: z.string().min(1), head: z.string().min(1) }).optional(),
});

export const evidenceFileSchema = z.looseObject({
  schema: z.literal(1),
  milestone: z.string().min(1),
  records: z.array(runRecordSchema).default([]),
});

export type RunRecord = Exact<z.infer<typeof runRecordSchema>>;
export type EvidenceFile = Exact<z.infer<typeof evidenceFileSchema>>;

export const RUN_WORDS = ["check", "test", "lint", "typecheck", "build", "integration", "e2e"] as const;
export const KINDS_AND_WORDS = [...evidenceKinds, ...RUN_WORDS] as const;
export const MOST_SCOPE = 200;

export type RunWord = (typeof RUN_WORDS)[number];
export type KindOrWord = (typeof KINDS_AND_WORDS)[number];

export function storedKind(name: string): { kind: EvidenceKind; label?: RunWord } {
  const kind = evidenceKinds.find((known) => known === name);
  if (kind !== undefined) return { kind };
  const word = RUN_WORDS.find((known) => known === name);
  if (word !== undefined) return { kind: "evidence", label: word };
  throw new TallyError(`'${name}' is not a kind of run: the kinds are ${evidenceKinds.join(", ")}, and the words ${RUN_WORDS.join(", ")} are kept as evidence with that label`);
}

export const isOfKind = (record: Pick<RunRecord, "kind" | "label">, asked: string): boolean => record.kind === asked || record.label === asked;
export type EvidenceKind = (typeof evidenceKinds)[number];

export const evidencePath = (repo: Repo, milestone: string): string => join(repo.recordsDir, "evidence", `${safeName(milestone)}.json`);

export async function readEvidence(repo: Repo, milestone: string): Promise<EvidenceFile> {
  try {
    return await readJson(evidencePath(repo, milestone), evidenceFileSchema);
  } catch (error: unknown) {
    if (error instanceof TallyError && error.message.endsWith("does not exist")) return { schema: 1, milestone, records: [] };
    throw error;
  }
}

export interface EvidenceInput {
  milestone: string;
  task: string;
  kind: EvidenceKind;
  command: readonly string[];
  cwd: string;
  started: string;
  seconds: number;
  exit: number;
  logPath?: string;
  summary?: Record<string, number | string | boolean>;
  note?: string;
  head?: string;
  dirty?: boolean;
  label?: string | undefined;
  scope?: string | undefined;
  trial?: { name: string; head: string } | undefined;
}

const LOGS = ".temp/tally/logs";

async function hashLog(repo: Repo, session: Session, logPath: string): Promise<{ log: RunRecord["log"]; text: string }> {
  const outside = (given: string): string => `the log must be inside the session's worktree: ${given}`;
  const logs = join(repo.root, LOGS);
  const { file, content } = await keptFile(logPath, { base: session.worktree, folders: [session.worktree, logs], outside, missing: missingFile("the log", session.worktree, logs) });
  return { log: file, text: content.toString("utf8") };
}

function notRed(exit: number, summary: EvidenceInput["summary"]): string | null {
  if (exit === 0) return "it exited 0";
  const failed = summary?.["failed"];
  if (typeof failed !== "number" || failed === 0) return `it exited ${exit} with no failed test, such as a compile or usage error`;
  return null;
}

const notGreen = (exit: number): string | null => (exit === 0 ? null : `it exited ${exit}`);

function reasonNot(kind: EvidenceKind, exit: number, summary: EvidenceInput["summary"]): string | null {
  if (kind === "red") return notRed(exit, summary);
  if (kind === "green") return notGreen(exit);
  return null;
}

export function judgeRun(run: Pick<EvidenceInput, "kind" | "exit"> & Partial<Pick<EvidenceInput, "summary" | "note">>): { kind: EvidenceKind; note?: string; notice?: string } {
  const { kind, exit, summary, note } = run;
  const reason = reasonNot(kind, exit, summary);
  if (reason === null) return { kind, ...(note === undefined ? {} : { note }) };
  const notice = `recorded as other, not ${kind}: ${reason}`;
  return { kind: "other", note: note === undefined ? notice : `${notice}; ${note}`, notice };
}

const joined = (parts: readonly (string | undefined)[]): string | undefined => {
  const said = parts.filter((part): part is string => part !== undefined && part !== "");
  return said.length === 0 ? undefined : said.join("; ");
};

export interface Counted {
  summary?: EvidenceInput["summary"];
  stopped?: string;
}

export function withSummary<T extends Pick<EvidenceInput, "note" | "summary">>(input: T, counted: Counted): T {
  const note = counted.stopped === undefined ? input.note : joined([counted.stopped, input.note]);
  return { ...input, ...(counted.summary === undefined ? {} : { summary: counted.summary }), ...(note === undefined ? {} : { note }) };
}

export const noticeOf = (stopped: string | undefined, notice: string | undefined): string | undefined => joined([notice, stopped]);

const UNSTARTED: Readonly<Record<number, string>> = {
  126: "the shell found a program it could not run",
  127: "the shell did not find a program",
};

export const isUnstarted = (exit: number): boolean => UNSTARTED[exit] !== undefined;

export function assertStarted(exit: number): void {
  const meaning = UNSTARTED[exit];
  if (meaning !== undefined) throw new TallyError(`not recorded: exit ${exit} means ${meaning}; fix the command and run it again`);
}

export function writableTrack(repo: Repo, session: Session, ledger: Ledger, input: Pick<EvidenceInput, "milestone" | "task">): string {
  const task = findTask(findMilestone(ledger, input.milestone), input.task);
  if (task === undefined) throw new TallyError(`'${input.task}' is not planned in ${input.milestone}`);
  assertMayWrite(repo, session, task.track);
  return task.track;
}

function composeRecord(session: Session, track: string, input: EvidenceInput, log?: RunRecord["log"]): RunRecord {
  return {
    id: randomUUID(),
    task: input.task,
    track,
    agent: session.agent,
    kind: input.kind,
    command: [...input.command],
    cwd: input.cwd,
    started: input.started,
    seconds: input.seconds,
    exit: input.exit,
    ...(log === undefined ? {} : { log }),
    ...(input.summary === undefined ? {} : { summary: input.summary }),
    ...(input.note === undefined ? {} : { note: input.note }),
    ...(input.head === undefined ? {} : { head: input.head }),
    ...(input.dirty === undefined ? {} : { dirty: input.dirty }),
    ...(input.label === undefined ? {} : { label: input.label }),
    ...(input.scope === undefined ? {} : { scope: input.scope }),
    ...(input.trial === undefined ? {} : { trial: { ...input.trial } }),
  };
}

function assertScope(scope: string | undefined): void {
  if (scope !== undefined && scope.length > MOST_SCOPE) throw new TallyError(`a run's scope holds at most ${MOST_SCOPE} characters; this one has ${scope.length}`);
}

async function appendRecord(repo: Repo, milestone: string, record: RunRecord): Promise<void> {
  assertCurrent(repo);
  const path = evidencePath(repo, milestone);
  await withLock(path, async () => {
    await assertStillPlanned(repo, milestone, record.task);
    const file = await readEvidence(repo, milestone);
    await writeJsonAtomic(path, { ...file, records: [...file.records, record] });
  });
}

const commitLine = (milestone: string, record: RunRecord): string => `${milestone} '${record.task}': ${record.kind} exit ${record.exit}`;

export async function recordEvidence(repo: Repo, session: Session, ledger: Ledger, input: EvidenceInput): Promise<{ record: RunRecord; commit: string | null; notice?: string }> {
  await assertStillPlanned(repo, input.milestone, input.task);
  const track = writableTrack(repo, session, ledger, input);
  assertStarted(input.exit);
  assertScope(input.scope);
  const read = input.logPath === undefined ? undefined : await hashLog(repo, session, input.logPath);
  const counted: Counted = input.summary !== undefined ? { summary: input.summary } : read === undefined ? {} : totalsOf(read.text, repo.config.commands.totals);
  const measured = withSummary(input, counted);
  const { notice, ...verdict } = judgeRun(measured);
  const record = composeRecord(session, track, { ...measured, ...verdict }, read?.log);
  await appendRecord(repo, input.milestone, record);
  const commit = await commitRecords(repo, commitLine(input.milestone, record));
  const told = noticeOf(counted.stopped, notice);
  return { record, commit, ...(told === undefined ? {} : { notice: told }) };
}

export interface Kept {
  record: RunRecord;
  recorded: boolean;
  commit: string | null;
  problem?: string;
  notice?: string;
}

async function committed(repo: Repo, milestone: string, record: RunRecord): Promise<Kept> {
  try {
    return { record, recorded: true, commit: await commitRecords(repo, commitLine(milestone, record)) };
  } catch (error: unknown) {
    return { record, recorded: true, commit: null, problem: `the record is written but not committed: ${messageOf(error)}` };
  }
}

export async function keepRun(repo: Repo, session: Session, track: string, input: EvidenceInput & { logPath: string }): Promise<Kept> {
  const { notice, ...verdict } = judgeRun(input);
  const judged = { ...input, ...verdict };
  const told = notice === undefined ? {} : { notice };
  try {
    assertStarted(input.exit);
    assertScope(input.scope);
    const { log } = await hashLog(repo, session, input.logPath);
    const record = composeRecord(session, track, judged, log);
    await appendRecord(repo, input.milestone, record);
    return { ...(await committed(repo, input.milestone, record)), ...told };
  } catch (error: unknown) {
    return { record: composeRecord(session, track, judged), recorded: false, commit: null, problem: messageOf(error), ...told };
  }
}

export async function listEvidence(repo: Repo, milestone: string, task?: string): Promise<RunRecord[]> {
  const file = await readEvidence(repo, milestone);
  return task === undefined ? file.records : file.records.filter((r) => r.task === task);
}

export interface MilestoneEvidence {
  milestone: string;
  records: RunRecord[];
}

export async function evidenceFiles(repo: Repo): Promise<string[]> {
  const dir = join(repo.recordsDir, "evidence");
  try {
    return (await readdir(dir)).filter((name) => name.endsWith(".json")).sort().map((name) => join(dir, name));
  } catch {
    return [];
  }
}

export async function readAllEvidence(repo: Repo): Promise<MilestoneEvidence[]> {
  const all: MilestoneEvidence[] = [];
  for (const path of await evidenceFiles(repo)) {
    const file = await readJson(path, evidenceFileSchema);
    all.push({ milestone: file.milestone, records: file.records });
  }
  return all;
}

export async function findEvidence(repo: Repo, id: string): Promise<{ milestone: string; record: RunRecord } | null> {
  for (const { milestone, records } of await readAllEvidence(repo)) {
    const record = records.find((r) => r.id === id);
    if (record !== undefined) return { milestone, record };
  }
  return null;
}
