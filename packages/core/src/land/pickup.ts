import { messageOf } from "../errors.ts";
import { SHORT } from "../ledger/items.ts";
import { hashOfLine, owedCommits } from "../ledger/owed.ts";
import { trailersOfCommits } from "../ledger/trailers.ts";
import { commitRecords, flushWhenFree, landingLockPath } from "../records/commit.ts";
import { plansOf, recordPlans, type Extra, type Planned } from "../records/from-commits.ts";
import { listSessions } from "../state/sessions.ts";
import { withLock, type Retries } from "../store/lock.ts";
import { Records, type Repo } from "../store/records.ts";
import { checkOnMain } from "./operator.ts";
import { queueFile, type Ticket } from "./queue.ts";
import { markedCommits } from "./marker.ts";
import { awaitsRecording } from "./ticket-files.ts";

export const MOST_PICKED = 100;
const DECIDING: Retries = { retries: 10, minTimeout: 100, maxTimeout: 250 };
const SUBJECT = "from Task trailers";

export interface PickedUp {
  recorded: string[];
  commit: string | null;
  left: number;
  more: boolean;
  problems: string[];
}

const NOTHING: PickedUp = { recorded: [], commit: null, left: 0, more: false, problems: [] };

const shortOf = (commit: string): string => commit.slice(0, SHORT);

async function inFlight(repo: Repo, now: Date): Promise<ReadonlySet<string>> {
  const tickets = (await queueFile(repo).read()).tickets;
  const commits = tickets.flatMap((ticket) => {
    if (ticket.state === "turn") return ticket.turn?.commits ?? [];
    return awaitsRecording(ticket, now) ? (ticket.landed?.commits ?? []) : [];
  });
  return new Set([...commits, ...(await markedCommits(repo, now))].map(shortOf));
}

export type Between = () => Promise<unknown>;

const nothingBetween: Between = async () => undefined;

const inFlightUnderLock = (repo: Repo, now: Date): Promise<ReadonlySet<string>> => withLock(landingLockPath(repo), () => inFlight(repo, now), DECIDING);

async function decided(repo: Repo, now: Date, most: number, between: Between): Promise<Planned | undefined> {
  const ledger = await new Records(repo).readLedger();
  const owed = await owedCommits(repo, ledger);
  if (owed.missing.length === 0) return undefined;
  const read = await trailersOfCommits(repo.root, owed.missing.map(hashOfLine).reverse());
  await between();
  const flyingAfterTheOwedRead = await inFlightUnderLock(repo, now);
  return plansOf(ledger, read.filter((one) => !flyingAfterTheOwedRead.has(shortOf(one.commit))), most);
}

const SAID_IN_SUBJECT = 3;

function subjectOf(messages: readonly string[]): string {
  const more = messages.length - SAID_IN_SUBJECT;
  return `${SUBJECT}: ${messages.slice(0, SAID_IN_SUBJECT).join("; ")}${more > 0 ? `; and ${more} more` : ""}`;
}

export async function committedRecords(repo: Repo, messages: readonly string[]): Promise<{ commit: string | null; problem?: string }> {
  if (messages.length === 0) return { commit: null };
  try {
    const commit = await commitRecords(repo, subjectOf(messages), messages.length > SAID_IN_SUBJECT ? messages.join("\n") : undefined);
    if ((await listSessions(repo)).length === 0) await flushWhenFree(repo);
    return { commit };
  } catch (error: unknown) {
    return { commit: null, problem: `the records from Task trailers were written and wait on disk, not committed: ${messageOf(error)}` };
  }
}

export async function recordNamed(repo: Repo, planned: Planned, extra: Extra, now: Date): Promise<PickedUp> {
  const done = await recordPlans(repo, planned.plans, extra, now);
  const { commit, problem } = await committedRecords(repo, done.messages);
  return { recorded: done.messages, commit, left: planned.left, more: planned.more, problems: [...done.problems, ...(problem === undefined ? [] : [problem])] };
}

export async function pickUpCommits(repo: Repo, now = new Date(), most = MOST_PICKED, between: Between = nothingBetween): Promise<PickedUp> {
  const planned = await decided(repo, now, most, between);
  if (planned === undefined || planned.plans.length === 0) return { ...NOTHING, left: planned?.left ?? 0 };
  await checkOnMain(repo);
  return recordNamed(repo, planned, {}, now);
}

const leftSaid = (left: number): string[] => (left === 0 ? [] : [`${left === 1 ? "1 commit names" : `${left} commits name`} what the ledger does not have, so ledger_check lists ${left === 1 ? "it" : "them"} in named`]);

const unnamedSaid = (count: number): string[] => (count === 0 ? [] : [`${count === 1 ? "1 commit" : `${count} commits`} named no task, so ledger_check lists ${count === 1 ? "it" : "them"} in missing`]);

export async function recordTicketCommits(repo: Repo, ticket: Ticket, now = new Date()): Promise<string | undefined> {
  const commits = ticket.landed?.commits ?? [];
  try {
    const named = await trailersOfCommits(repo.root, commits);
    const planned = plansOf(await new Records(repo).readLedger(), named);
    const done = await recordNamed(repo, planned, { checked: ticket.check === "tip" ? "tip" : undefined, under: ticket.under }, now);
    const said = [...done.recorded, ...leftSaid(planned.left), ...done.problems];
    return said.length === 0 ? undefined : [...said, ...unnamedSaid(named.filter((one) => one.names.length === 0).length)].join("; ");
  } catch (error: unknown) {
    return `landed at ${ticket.landed?.head ?? "?"}, but recording its commits from their Task trailers failed: ${messageOf(error)}; record each with tally task land`;
  }
}
