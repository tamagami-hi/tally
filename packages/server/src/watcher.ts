import { createHash } from "node:crypto";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { CONTEXT_DIR, CloseBusy, LEDGER_FILE, Records, advance, pickUpCommits, type PickedUp, finishPendingClose, closeIdleSessions, closeIdleTracks, collect, flushPendingPhase, isActive, queueFile, evidenceFiles, manualFiles, gitOut, listClaims, listLocks, listSessions, linesPrint, readLines, messageOf, runningOf, statePath, takeResults, worktrees, writeTicketFiles, type Claim, type DiskOptions, type HeldLock, type LineView, type Repo, type Session, type StatusData } from "@tally/core";
import { commitCount, commitGraph, graphBranches, type LaidCommit } from "./graph.ts";

export interface QueuedLanding {
  ticket: string;
  track: string;
  agent: string;
  state: "queued" | "turn";
  since: string;
  running?: string;
}

export interface LiveState {
  sessions: Session[];
  claims: Claim[];
  locks: HeldLock[];
  queue: QueuedLanding[];
  lines?: LineView[];
}

export interface Snapshot {
  status: StatusData;
  graph: LaidCommit[];
  graphTotal: number;
  state: LiveState;
  takenAt: string;
}

export type Listener = (snapshot: Snapshot) => void;

async function filesIn(folder: string): Promise<string[]> {
  try {
    return (await readdir(folder, { withFileTypes: true })).filter((entry) => entry.isFile()).map((entry) => join(folder, entry.name)).sort();
  } catch {
    return [];
  }
}

async function stamp(path: string): Promise<string> {
  try {
    const info = await stat(path);
    return `${info.mtimeMs}:${info.size}`;
  } catch {
    return "none";
  }
}

async function turnsRunning(repo: Repo, now: Date): Promise<string[]> {
  const turns = (await queueFile(repo).read()).tickets.filter((ticket) => ticket.state === "turn");
  return Promise.all(turns.map(async (ticket) => `${ticket.id} ${(await runningOf(repo, ticket, now)) ?? ""}`));
}

export async function fingerprint(repo: Repo, now = new Date()): Promise<string> {
  const parts: string[] = [(await gitOut(repo.root, ["for-each-ref", "--format=%(refname) %(objectname)"])) ?? ""];
  parts.push((await gitOut(repo.root, ["rev-parse", "--verify", "-q", "origin/main"])) ?? "");
  for (const tree of (await worktrees(repo.root)).values()) {
    parts.push(tree, (await gitOut(tree, ["status", "--porcelain=v1", "--untracked-files=all"])) ?? "");
  }
  const records = [...(await filesIn(repo.recordsDir)), ...(await filesIn(join(repo.recordsDir, CONTEXT_DIR)))];
  for (const path of [...records, ...(await evidenceFiles(repo)), ...(await manualFiles(repo))]) parts.push(path, await stamp(path));
  for (const name of ["sessions.json", "claims.json", "locks.json", "queue.json"]) parts.push(await stamp(statePath(repo, name)));
  parts.push(...(await turnsRunning(repo, now)));
  if ((repo.config.commands.lines ?? []).length > 0) parts.push(await linesPrint(repo, now));
  return createHash("sha256").update(parts.join("\u0000")).digest("hex");
}

async function landings(repo: Repo): Promise<QueuedLanding[]> {
  const waiting = (await queueFile(repo).read()).tickets.filter(isActive);
  return Promise.all(waiting.map(async (ticket): Promise<QueuedLanding> => {
    const running = await runningOf(repo, ticket);
    return { ticket: ticket.id, track: ticket.track, agent: ticket.agent, state: ticket.state === "turn" ? "turn" : "queued", since: ticket.turn?.startedAt ?? ticket.since, ...(running === undefined ? {} : { running }) };
  }));
}

export async function snapshot(repo: Repo): Promise<Snapshot> {
  const ledger = await new Records(repo).readLedger();
  const status = await collect(repo, ledger);
  const branches = graphBranches(repo.config);
  const graph = await commitGraph(repo.root, branches);
  const graphTotal = await commitCount(repo.root, branches);
  const lines = await readLines(repo);
  const state: LiveState = { sessions: await listSessions(repo), claims: await listClaims(repo), locks: await listLocks(repo), queue: await landings(repo), ...(lines === undefined ? {} : { lines }) };
  return { status, graph, graphTotal, state, takenAt: new Date().toISOString() };
}

export type RepoGetter = () => Promise<Repo>;

const MOST_LINE = 500;
const CUT = "…";

const atMost = (line: string): string => (line.length <= MOST_LINE ? line : `${line.slice(0, MOST_LINE - CUT.length)}${CUT}`);

export const problemLine = (name: string, text: string): string => atMost(`tally: a problem in ${name}: ${text}`);

const clearedLine = (name: string): string => atMost(`tally: ${name} has no problem now`);

const toStderr = (line: string): void => void process.stderr.write(`${line}\n`);

const UNNAMED = "a repository";

export const PROBLEM_HOLD_MS = 60 * 60 * 1000;
export const PICKUP_PAUSE_MS = 5 * 60 * 1000;
export const QUEUE_MOVES = true;
export const DEFAULT_INTERVAL_MS = 2_000;

interface Held {
  text: string;
  until: number;
}

interface Kept {
  problems: string[];
  failed?: { error: unknown };
}

interface Looked {
  head: string;
  at: number;
  failed: boolean;
  left: boolean;
  stamp: string;
}

export type PickUp = (repo: Repo) => Promise<PickedUp>;

const pickupLine = (why: string): string => `the commits' Task trailers were not picked up: ${why}; tried again when main moves or in ${PICKUP_PAUSE_MS / 60_000} minutes`;

const ledgerStamp = (repo: Repo): Promise<string> => stamp(join(repo.recordsDir, LEDGER_FILE));

async function isDue(repo: Repo, looked: Looked | undefined, head: string, now: number): Promise<boolean> {
  if (looked === undefined || looked.head !== head) return true;
  if (!looked.failed && !looked.left) return false;
  if (looked.failed && now - looked.at >= PICKUP_PAUSE_MS) return true;
  return (await ledgerStamp(repo)) !== looked.stamp;
}

export class Watcher {
  readonly intervalMs: number;
  private readonly source: RepoGetter;
  private listeners = new Set<Listener>();
  private timer: NodeJS.Timeout | undefined;
  private last: string | undefined;
  private latest: Snapshot | undefined;
  private busy = false;
  private inFlight: Promise<void> = Promise.resolve();
  private failure: string | undefined;
  private held: readonly Held[] = [];
  private said: ReadonlySet<string> = new Set();
  private readonly holdMs: number;
  private readonly now: () => number;
  private readonly log: (line: string) => void;
  private readonly disk: DiskOptions;
  private name: string;
  private logged: string | undefined;
  private looked: Looked | undefined;
  private unpicked: string | undefined;
  private readonly pickUp: PickUp;
  private halt: () => void = () => undefined;
  readonly stopped = new Promise<void>((done) => {
    this.halt = done;
  });

  constructor(repo: Repo | RepoGetter, options: { intervalMs?: number; holdMs?: number; now?: () => number; log?: (line: string) => void; name?: string; disk?: DiskOptions; pickUp?: PickUp } = {}) {
    this.source = typeof repo === "function" ? repo : () => Promise.resolve(repo);
    this.intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
    this.holdMs = options.holdMs ?? PROBLEM_HOLD_MS;
    this.now = options.now ?? Date.now;
    this.log = options.log ?? toStderr;
    this.disk = options.disk ?? {};
    this.pickUp = options.pickUp ?? ((one) => pickUpCommits(one));
    this.name = options.name ?? (typeof repo === "function" ? UNNAMED : repo.name);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async current(): Promise<Snapshot> {
    if (this.latest === undefined) {
      const repo = await this.source();
      this.latest = await snapshot(repo);
      this.last = await fingerprint(repo);
    }
    return this.latest;
  }

  start(): void {
    if (this.timer !== undefined) return;
    this.timer = setInterval(() => void this.tick(), this.intervalMs);
  }

  async stop(): Promise<void> {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
    this.halt();
    await this.inFlight;
  }

  get lastFailure(): string | undefined {
    return this.failure;
  }

  private hold(problems: readonly string[]): string[] {
    const now = this.now();
    this.held = [...this.held.filter((one) => one.until > now), ...problems.map((text) => ({ text, until: now + this.holdMs }))];
    return this.held.map((one) => one.text);
  }

  private failing(problems: readonly string[]): string | undefined {
    const all = [...this.hold([]), ...(this.unpicked === undefined ? [] : [this.unpicked]), ...problems];
    return all.length === 0 ? undefined : all.join("; ");
  }

  private unsaid(problems: readonly string[]): string[] {
    const fresh = problems.filter((problem) => !this.said.has(problem));
    this.said = new Set(problems);
    return fresh;
  }

  private told(): void {
    if (this.failure === this.logged) return;
    if (this.failure !== undefined) this.log(problemLine(this.name, this.failure));
    else this.log(clearedLine(this.name));
    this.logged = this.failure;
  }

  private async housekeeping(repo: Repo): Promise<string[]> {
    await finishPendingClose(repo);
    await takeResults(repo);
    this.hold((await closeIdleSessions(repo)).problems);
    return (await closeIdleTracks(repo, undefined, this.disk)).problems;
  }

  private async beat(repo: Repo): Promise<void> {
    this.hold(this.unsaid(await writeTicketFiles(repo)));
  }

  private async pickedUp(repo: Repo): Promise<void> {
    const head = await gitOut(repo.root, ["rev-parse", "--verify", "-q", `refs/heads/${repo.config.mainBranch}`]).catch(() => null);
    const now = this.now();
    if (head === null || !(await isDue(repo, this.looked, head, now))) return;
    const stampBeforeTheRun = await ledgerStamp(repo);
    try {
      const done = await this.pickUp(repo);
      const failed = done.problems.length > 0;
      this.looked = { head: done.more && !failed ? "" : head, at: now, failed, left: done.left > 0, stamp: stampBeforeTheRun };
      this.unpicked = done.problems.length === 0 ? undefined : pickupLine(done.problems.join("; "));
    } catch (error: unknown) {
      this.looked = { head, at: now, failed: true, left: false, stamp: stampBeforeTheRun };
      this.unpicked = pickupLine(messageOf(error));
    }
  }

  private async moveQueue(repo: Repo): Promise<string[]> {
    const kept: Kept = await this.housekeeping(repo).then((problems): Kept => ({ problems }), (error: unknown): Kept => ({ problems: [], failed: { error } }));
    if (kept.failed?.error instanceof CloseBusy) {
      await this.beat(repo);
      throw kept.failed.error;
    }
    try {
      await advance(repo, new Date(), QUEUE_MOVES);
    } finally {
      await this.beat(repo);
      await this.pickedUp(repo);
    }
    if (kept.failed !== undefined) throw kept.failed.error;
    return kept.problems;
  }

  private tick(): Promise<void> {
    if (this.busy) return this.inFlight;
    this.busy = true;
    this.inFlight = (async () => {
      try {
        const repo = await this.source();
        this.name = repo.name;
        const idle = await this.moveQueue(repo);
        await flushPendingPhase(repo);
        const now = await fingerprint(repo);
        if (now !== this.last) {
          const fresh = await snapshot(repo);
          this.last = now;
          this.latest = fresh;
          for (const listener of this.listeners) listener(fresh);
        }
        this.failure = this.failing(idle);
      } catch (error: unknown) {
        if (!(error instanceof CloseBusy)) this.failure = this.failing([messageOf(error)]);
      } finally {
        this.told();
        this.busy = false;
      }
    })();
    return this.inFlight;
  }
}
