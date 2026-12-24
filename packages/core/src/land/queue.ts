import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { z } from "zod";
import { TallyError } from "../errors.ts";
import { assertMayPark } from "../ledger/deferred.ts";
import { reviewNote } from "../ledger/review-gaps.ts";
import { reviewsWhenRequired } from "../records/reviews.ts";
import { assertDeferred, copyPart } from "../ledger/waits.ts";
import { deferredSchema, type Deferred } from "../schema/ledger.ts";
import { StateFile } from "../state/file.ts";
import { isOperator, type Session } from "../state/sessions.ts";
import type { Repo } from "../store/records.ts";
import { assertLinksFound } from "./checkout.ts";
import { assertTargetLandable } from "./record.ts";
import { checkTrackPaths } from "./checks.ts";
import { branchBrings, branchChanges, checkCheckout } from "./operator.ts";
import { assertNamedAtJoin } from "./named-join.ts";
import { assertBaseLanded } from "../tracks/on.ts";
import { isDocumentation, statePath, trackOf, worktreeOf } from "./paths.ts";
import { runningOf } from "./running.ts";
import { shellWord } from "./runner.ts";
import { ticketFiles } from "./wait-script.ts";

export const ticketStates = ["queued", "turn", "landed", "failed", "cancelled"] as const;

const turnSchema = z.object({
  name: z.string(),
  startedAt: z.string(),
  base: z.string(),
  rebased: z.string(),
  commits: z.array(z.string()),
  checked: z.array(z.string()).optional(),
  script: z.string(),
  result: z.string(),
});

export const ticketSchema = z.object({
  id: z.string().min(1),
  sessionId: z.string().min(1),
  track: z.string().min(1),
  agent: z.string().min(1),
  worktree: z.string().min(1),
  files: z.array(z.string()),
  message: z.string().optional(),
  target: z.object({ milestone: z.string().min(1), task: z.string().min(1), under: z.array(z.string().min(1)).optional(), add: z.boolean().optional() }).optional(),
  verified: z.string().optional(),
  deferred: z.array(deferredSchema).optional(),
  check: z.enum(["each", "tip"]).optional(),
  under: z.array(z.string().min(1)).optional(),
  state: z.enum(ticketStates),
  since: z.string(),
  attempts: z.number().int().nonnegative().default(0),
  committed: z.object({ before: z.string(), tip: z.string() }).optional(),
  turn: turnSchema.optional(),
  landed: z.object({ head: z.string(), commits: z.array(z.string()), recording: z.string().optional(), fromTrailers: z.literal(true).optional() }).optional(),
  note: z.string().optional(),
  problem: z.string().optional(),
  endedAt: z.string().optional(),
});

const queueSchema = z.object({ tickets: z.array(ticketSchema) });

export type Ticket = z.infer<typeof ticketSchema>;
export type Turn = z.infer<typeof turnSchema>;
export type Queue = z.infer<typeof queueSchema>;

export interface JoinInput {
  files: readonly string[];
  message?: string;
  target?: { milestone: string; task: string; under?: readonly string[] | undefined; add?: boolean | undefined };
  verified?: string;
  deferred?: readonly Deferred[] | undefined;
  check?: "each" | "tip" | undefined;
  under?: readonly string[] | undefined;
}

export interface TicketView {
  ticket: string;
  state: Ticket["state"];
  check?: "tip";
  position: number | null;
  ahead: { track: string; agent: string; state: Ticket["state"]; since: string; running?: string }[];
  run?: string;
  landed?: Ticket["landed"];
  note?: string;
  problem?: string;
}

const KEPT_FINISHED = 20;
const TIP_ON_TASK = "a landing that checks its tip only is recorded on a task: give the landing its milestone and task";
export const UNDER_ON_TASK = "under is recorded on a task: give the landing its milestone and task";
const DEFERRED_ON_TASK = "deferred parts are recorded on a task: give the landing its milestone and task";
const TICKET_LENGTH = 8;

export const isActive = (ticket: Ticket): boolean => ticket.state === "queued" || ticket.state === "turn";

export const queueFile = (repo: Pick<Repo, "stateDir">): StateFile<Queue> => new StateFile(statePath(repo, "queue.json"), queueSchema, () => ({ tickets: [] }));

export async function turnInProgress(repo: Pick<Repo, "stateDir">): Promise<boolean> {
  return (await queueFile(repo).read()).tickets.some((ticket) => ticket.state === "turn");
}

function trimmed(tickets: Ticket[]): Ticket[] {
  const finished = tickets.filter((ticket) => !isActive(ticket));
  const dropped = new Set(finished.slice(0, Math.max(0, finished.length - KEPT_FINISHED)).map((ticket) => ticket.id));
  return tickets.filter((ticket) => !dropped.has(ticket.id));
}

export async function putTicket(repo: Repo, next: Ticket): Promise<Ticket> {
  return queueFile(repo).update((queue) => ({ value: { tickets: trimmed(queue.tickets.map((ticket) => (ticket.id === next.id ? next : ticket))) }, result: next }));
}

export interface Swapped {
  ticket: Ticket;
  swapped: boolean;
}

export async function swapTicket(repo: Repo, read: Ticket, next: Ticket): Promise<Swapped> {
  return queueFile(repo).update((queue): { value: Queue; result: Swapped } => {
    const current = queue.tickets.find((ticket) => ticket.id === read.id);
    if (current === undefined || current.state !== read.state) return { value: queue, result: { ticket: current ?? read, swapped: false } };
    return { value: { tickets: trimmed(queue.tickets.map((ticket) => (ticket.id === next.id ? next : ticket))) }, result: { ticket: next, swapped: true } };
  });
}

export async function joinQueue(repo: Repo, session: Session, input: JoinInput, now = new Date()): Promise<Ticket> {
  const track = trackOf(repo.config, session.track);
  await assertBaseLanded(repo, track.name);
  if ((input.message !== undefined) !== (input.files.length > 0)) throw new TallyError("a new commit needs both a message and explicit files");
  for (const name of input.files) {
    if (isAbsolute(name) || name.split("/").includes("..")) throw new TallyError(`file must be relative to the worktree: ${name}`);
  }
  const committed = await branchChanges(repo, track.branch);
  checkTrackPaths(track, { files: input.files, committed: await branchBrings(repo, track.branch, committed) });
  await assertTargetLandable(repo, input.target);
  if (input.verified === undefined) await assertLinksFound(session.worktree, repo.root, repo.config.commands.landing?.link ?? []);
  if (input.verified !== undefined && input.files.some((name) => !isDocumentation(name, repo.config))) throw new TallyError("--verified-code is only for documentation/evidence on already checked code");
  if (input.check === "tip" && repo.config.commands.landing?.tip === "never") throw new TallyError("this repository checks each commit alone (commands.landing.tip is never), so a landing cannot ask to check its tip only");
  const deferred = input.deferred ?? [];
  if (deferred.length > 0 && input.target === undefined) throw new TallyError(`${DEFERRED_ON_TASK}; a landing recorded from its commits' trailers takes none, since it may hold several tasks`);
  if (input.target === undefined && input.check === "tip") await assertNamedAtJoin(repo, track, input.message, TIP_ON_TASK);
  if (input.target === undefined && input.under !== undefined) await assertNamedAtJoin(repo, track, input.message, UNDER_ON_TASK);
  assertDeferred(deferred);
  await assertMayPark(repo, session, deferred);
  await checkCheckout(repo, [...input.files, ...committed]);
  const note = input.target === undefined ? undefined : reviewNote(await reviewsWhenRequired(repo), repo.config.reviews, input.target.milestone, input.target.task);
  const ticket: Ticket = {
    id: randomUUID().slice(0, TICKET_LENGTH),
    sessionId: session.id,
    track: session.track,
    agent: session.agent,
    worktree: session.worktree,
    files: [...input.files],
    ...(input.message === undefined ? {} : { message: input.message }),
    ...(input.target === undefined ? {} : { target: { milestone: input.target.milestone, task: input.target.task, ...(input.target.under === undefined ? {} : { under: [...input.target.under] }), ...(input.target.add === true ? { add: true } : {}) } }),
    ...(input.verified === undefined ? {} : { verified: input.verified }),
    ...(deferred.length === 0 ? {} : { deferred: deferred.map(copyPart) }),
    ...(input.check === "tip" ? { check: "tip" as const } : {}),
    ...(input.target === undefined && input.under !== undefined ? { under: [...input.under] } : {}),
    state: "queued",
    since: now.toISOString(),
    attempts: 0,
    ...(note === undefined ? {} : { note }),
  };
  return queueFile(repo).update((queue) => {
    const held = queue.tickets.find((other) => other.sessionId === session.id && isActive(other));
    if (held !== undefined) throw new TallyError(`this session already has ticket ${held.id} in the queue`);
    return { value: { tickets: [...queue.tickets, ticket] }, result: ticket };
  });
}

export function trackSession(repo: Repo, name: string, agent: string, now = new Date()): Session {
  const track = trackOf(repo.config, name);
  const stamp = now.toISOString();
  return { id: `${agent}-${name}`, track: name, worktree: worktreeOf(repo, track), branch: track.branch, agent, openedAt: stamp, lastSeenAt: stamp };
}

export async function findTicket(repo: Repo, id: string): Promise<{ ticket: Ticket; queue: Queue }> {
  const queue = await queueFile(repo).read();
  const ticket = queue.tickets.find((one) => one.id === id);
  if (ticket === undefined) throw new TallyError(`no ticket ${id}; a finished ticket is kept for the last ${KEPT_FINISHED} landings`);
  return { ticket, queue };
}

export async function cancelTicket(repo: Repo, session: Session, id: string, now = new Date()): Promise<Ticket> {
  return queueFile(repo).update((queue) => {
    const ticket = queue.tickets.find((one) => one.id === id);
    if (ticket === undefined) throw new TallyError(`no ticket ${id}`);
    if (ticket.sessionId !== session.id && !isOperator(repo, session)) throw new TallyError(`ticket ${id} belongs to another session`);
    if (ticket.state !== "queued") throw new TallyError(`ticket ${id} is ${ticket.state}; only a ticket that has not had its turn can be cancelled`);
    const cancelled: Ticket = { ...ticket, state: "cancelled", endedAt: now.toISOString() };
    return { value: { tickets: queue.tickets.map((one) => (one.id === id ? cancelled : one)) }, result: cancelled };
  });
}

async function aheadOf(repo: Repo, one: Ticket, now: Date): Promise<TicketView["ahead"][number]> {
  const running = await runningOf(repo, one, now);
  return { track: one.track, agent: one.agent, state: one.state, since: one.turn?.startedAt ?? one.since, ...(running === undefined ? {} : { running }) };
}

async function runOf(ticket: Ticket, moving: boolean): Promise<string | undefined> {
  const { script } = ticketFiles(ticket.worktree, ticket.id);
  if (moving && isActive(ticket) && (await stat(script).then(() => true, () => false))) return `sh ${shellWord(script)}`;
  return ticket.state === "turn" && ticket.turn !== undefined ? `sh ${shellWord(ticket.turn.script)}` : undefined;
}

export async function ticketView(repo: Repo, id: string, moving = false, now = new Date()): Promise<TicketView> {
  const { ticket, queue } = await findTicket(repo, id);
  const active = queue.tickets.filter(isActive);
  const index = active.findIndex((one) => one.id === id);
  const run = await runOf(ticket, moving);
  return {
    ticket: ticket.id,
    state: ticket.state,
    ...(ticket.check === "tip" ? { check: "tip" as const } : {}),
    position: index === -1 ? null : index,
    ahead: index === -1 ? [] : await Promise.all(active.slice(0, index).map((one) => aheadOf(repo, one, now))),
    ...(run === undefined ? {} : { run }),
    ...(ticket.landed === undefined ? {} : { landed: ticket.landed }),
    ...(ticket.note === undefined ? {} : { note: ticket.note }),
    ...(ticket.problem === undefined ? {} : { problem: ticket.problem }),
  };
}
