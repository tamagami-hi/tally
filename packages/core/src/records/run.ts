import { spawn } from "node:child_process";
import { createWriteStream, existsSync } from "node:fs";
import { mkdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { TallyError } from "../errors.ts";
import { landingEnvironment } from "../land/run.ts";
import type { Ledger } from "../schema/ledger.ts";
import type { Repo } from "../store/records.ts";
import type { Session } from "../state/sessions.ts";
import { runnerLine } from "../land/runner.ts";
import type { LineTiming } from "../land/line-shell.ts";
import { inLine } from "../land/line-wrap.ts";
import { lineOfKind } from "../schema/lines.ts";
import { isUnstarted, keepRun, noticeOf, storedKind, withSummary, writableTrack, type Kept } from "./evidence.ts";
import { safeName } from "./handoffs.ts";
import { totalsOf } from "./totals.ts";
import { treeState } from "./tree-state.ts";

export interface RunInput {
  milestone: string;
  task: string;
  kind: string;
  command: readonly string[];
  note?: string;
  lineTiming?: LineTiming;
}

const MOST_LAST_LINE = 200;
const CANNOT_START: Readonly<Record<string, string>> = { ENOENT: "is not found", EACCES: "cannot be run" };
const ELSEWHERE = "this service runs in a container without the project's tools, so it runs no command; run the line in your own shell: the runner records the run, and evidence_list shows the record a few seconds later";

const lineOf = (session: Session, input: RunInput): string => runnerLine(session.worktree, input);

function lastLine(text: string): string {
  const line = text.trimEnd().split("\n").at(-1) ?? "";
  return line === "" ? "the log is empty" : `the log ends: ${line.slice(0, MOST_LAST_LINE)}`;
}

function startFailure(session: Session, input: RunInput, program: string, error: NodeJS.ErrnoException): TallyError {
  const command = input.command.join(" ");
  const why = CANNOT_START[error.code ?? ""];
  if (why === undefined) return new TallyError(`${command} could not start: ${error.message}`);
  return new TallyError(`${command} could not start: ${program} ${why} where this service runs; run it in your own shell, and the runner records it: ${lineOf(session, input)}`);
}

function told(session: Session, input: RunInput, kept: Kept, text: string): Kept {
  if (kept.recorded || !isUnstarted(kept.record.exit)) return kept;
  return { ...kept, problem: `${kept.problem ?? "not recorded"}; ${lastLine(text)}; in your own shell: ${lineOf(session, input)}` };
}

const WHOLE_SECONDS = /^\d+$/;
const NO_TELLING = "/dev/null";

interface InTheLine {
  argv: readonly string[];
  name?: string;
  waited?: string;
}

async function throughTheLine(repo: Repo, session: Session, input: RunInput, base: string): Promise<InTheLine> {
  const line = lineOfKind(repo.config.commands.lines, input.kind);
  if (line === undefined) return { argv: input.command };
  const waited = `${base}.waited`;
  const waiter = { track: session.track, kind: input.kind, waited, told: NO_TELLING, ...(input.lineTiming === undefined ? {} : { timing: input.lineTiming }) };
  return { argv: await inLine(repo, line, waiter, input.command), name: line.name, waited };
}

async function waitedOf(line: InTheLine, text: string): Promise<{ waited?: number }> {
  if (line.waited === undefined) return {};
  const said = (await readFile(line.waited, "utf8").catch(() => "")).trim();
  await rm(line.waited, { force: true });
  if (!WHOLE_SECONDS.test(said)) throw new TallyError(`the ${line.name ?? ""} line could not be joined, so the command did not run and nothing is recorded; ${lastLine(text)}`);
  return { waited: Number(said) };
}

interface Ran {
  exit: number;
  text: string;
  gaveUp: boolean;
}

function ran(session: Session, input: RunInput, line: InTheLine, logPath: string, env: NodeJS.ProcessEnv, signal: AbortSignal | undefined): Promise<Ran> {
  const [program = "", ...args] = line.argv;
  return new Promise((done, fail) => {
    const chunks: string[] = [];
    const file = createWriteStream(logPath);
    const child = spawn(program, args, { cwd: session.worktree, env, stdio: ["ignore", "pipe", "pipe"] });
    let gaveUp = false;
    const giveUp = (): void => {
      if (line.waited === undefined || existsSync(line.waited)) return;
      gaveUp = true;
      child.kill("SIGTERM");
    };
    signal?.addEventListener("abort", giveUp, { once: true });
    if (signal?.aborted === true) giveUp();
    const take = (chunk: Buffer): void => {
      file.write(chunk);
      chunks.push(chunk.toString("utf8"));
    };
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    child.on("error", (error) => fail(startFailure(session, input, program, error)));
    child.on("close", (code) => {
      signal?.removeEventListener("abort", giveUp);
      file.end(() => done({ exit: code ?? 1, text: chunks.join(""), gaveUp }));
    });
  });
}

const MS_PER_SECOND = 1000;

export const ownSeconds = (elapsedMs: number, waitedSeconds: number): number => Math.max(0, elapsedMs - waitedSeconds * MS_PER_SECOND) / MS_PER_SECOND;

export async function runEvidence(repo: Repo, session: Session, ledger: Ledger, input: RunInput, now = new Date(), signal?: AbortSignal): Promise<Kept & { logPath: string }> {
  if (input.command[0] === undefined) throw new TallyError("the command is empty");
  const stored = storedKind(input.kind);
  const track = writableTrack(repo, session, ledger, input);
  const folder = join(session.worktree, ".temp", safeName(session.track), "tally", safeName(input.milestone));
  await mkdir(folder, { recursive: true });
  const stamp = now.toISOString().replaceAll(/[:.]/g, "-");
  const logPath = join(folder, `${stamp}-${input.kind}-${safeName(input.task)}.log`);
  const line = await throughTheLine(repo, session, input, logPath);
  const env = await landingEnvironment(repo, session.worktree, session.track);
  const ranOn = await treeState(session.worktree, session.track);
  const started = Date.now();
  const { exit, text, gaveUp } = await ran(session, input, line, logPath, env, signal);
  if (gaveUp) {
    await rm(line.waited ?? "", { force: true });
    throw new TallyError(`the call was given up while it waited in the ${line.name ?? ""} line, so nothing ran and nothing is recorded`);
  }
  const counted = totalsOf(text, repo.config.commands.totals);
  const waited = await waitedOf(line, text);
  const kept = await keepRun(repo, session, track, withSummary({
    milestone: input.milestone,
    task: input.task,
    ...stored,
    command: input.command,
    cwd: session.worktree,
    started: new Date(started + (waited.waited ?? 0) * MS_PER_SECOND).toISOString(),
    seconds: ownSeconds(Date.now() - started, waited.waited ?? 0),
    exit,
    logPath,
    ...(input.note === undefined ? {} : { note: input.note }),
    ...ranOn,
    ...waited,
  }, counted));
  const notice = noticeOf(counted.stopped, kept.notice);
  return { ...told(session, input, { ...kept, ...(notice === undefined ? {} : { notice }) }, text), logPath };
}

export interface NotRun {
  ran: false;
  run: string;
  why: string;
}

export function runnerInstead(repo: Repo, session: Session, ledger: Ledger, input: RunInput): NotRun {
  if (input.command.length === 0) throw new TallyError("the command is empty");
  storedKind(input.kind);
  writableTrack(repo, session, ledger, input);
  if (input.milestone.includes(":")) throw new TallyError(`the runner cannot name milestone ${input.milestone}, since it splits MILESTONE:TASK at the first ':'; record the run with evidence_record`);
  return { ran: false, run: lineOf(session, input), why: ELSEWHERE };
}
