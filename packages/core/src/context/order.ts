import { readCycles } from "../cycles/file.ts";
import { gitOut } from "../git/run.ts";
import { waitsOf } from "../ledger/waits.ts";
import { findCited, type Cited, type Lookup } from "../records/cited.ts";
import { readDecisions, type DecisionState, type DecisionsFile } from "../records/decisions.ts";
import { readHandoff, type HandoffNote } from "../records/handoffs.ts";
import type { Ledger } from "../schema/ledger.ts";
import { listClaims, type Claim } from "../state/claims.ts";
import { listSessions, type Session } from "../state/sessions.ts";
import { branches } from "../status/tracks.ts";
import { tolerated } from "../store/json.ts";
import { Records, type Repo } from "../store/records.ts";
import { buildersLand } from "../schema/config.ts";
import { rulebookOf, trailerLine, type BriefRule, type BriefTask, type Rulebook, type Working } from "./brief-level.ts";
import { readEntries, type Entry, type EntryKind } from "./entries.ts";
import { isInForce } from "./find.ts";
import { overlaps } from "./match.ts";
import { inRulebookOrder } from "./rulebook.ts";
import { isWithdrawn, marksOf } from "../records/decision-record.ts";
import { historyOf, type HistoryRow } from "./history.ts";

export const ORDER_ROOM = 20_000;
export const ORDER_HISTORY = 8;
const READ_HISTORY = "covering with the track's paths answers them";

export const COORDINATOR_LANDS = "The coordinator lands this track after review, so the builder's work ends at its hand-off.";

export interface OrderOptions {
  room?: number;
}

export type OrderCited =
  | { id: string; of: "decision"; group: string; state: DecisionState; text: string; accept?: string[]; changed?: string; unconfirmed?: true; disputed?: true }
  | { id: string; of: "entry"; kind: EntryKind; title: string; text: string; changed?: string }
  | { id: string; of: "question"; question: string; meanwhile: string; answer?: { decision: string; said?: string; at: string } }
  | { id: string; of: "note"; from: string; text: string; changed?: string; cycle?: number }
  | { id: string; of: "review"; milestone: string; task: string; verdict: string; summary: string; cycle?: number }
  | { id: string; missing: string };

export interface OrderTask extends BriefTask {
  accept?: string[];
  cites?: string[];
}

export interface OrderBrief {
  level: "order";
  lands: boolean;
  landing?: string;
  trailer: string;
  track: { name: string; handoff: HandoffNote | null; tasks: OrderTask[] };
  cited: OrderCited[];
  citedLeftOut?: { ids: string[]; read: string };
  rules: BriefRule[];
  rulesLeftOut?: { ids: string[]; read: string };
  history?: HistoryRow[];
  historyLeftOut?: { count: number; read: string };
  entries: { id: string; kind: EntryKind; title: string }[];
  working: Working[];
  others: number;
  rulebook: Rulebook;
  cycle: { n: number };
}

const RULE: EntryKind = "rule";
const WITH_TEXT: readonly string[] = ["authority", "safety"];
const READ_RULES = "each is read whole by its id: rulebook_get answers every rule, context_get one";
const READ_WHOLE = "each is read whole by its id: decision_list, context_get, question_list, note_list or review_list, with cycle for one a closed cycle holds";
const EMPTY_DECISIONS: DecisionsFile = { schema: 1, decisions: [], replaced: [] };

export function applying(repo: Repo, track: string, inForce: readonly Entry[]): Entry[] {
  const area = repo.config.tracks.find((t) => t.name === track)?.paths;
  const isWithin = (entry: Entry): boolean => area === undefined || area.length === 0 || entry.paths.length === 0 || entry.paths.some((path) => area.some((within) => overlaps(path, within)));
  return inForce.filter((entry) => entry.kind !== RULE && isWithin(entry));
}

function orderTasks(ledger: Ledger, track: string, claims: readonly Claim[]): OrderTask[] {
  return ledger.milestones.flatMap((milestone) => milestone.tasks.filter((task) => task.track === track && task.commit === undefined).map((task): OrderTask => {
    const claim = claims.find((one) => one.milestone === milestone.id && one.task === task.id);
    const waits = waitsOf(task);
    return {
      milestone: milestone.id, id: task.id, ...(waits.length === 0 ? {} : { waits: waits.join("; ") }), ...(claim === undefined ? {} : { claimedBy: claim.agent }),
      ...(task.brief === undefined ? {} : { brief: task.brief }), ...(task.paths === undefined ? {} : { paths: task.paths }), ...(task.accept === undefined ? {} : { accept: task.accept }), ...(task.cites === undefined ? {} : { cites: task.cites }),
    };
  }));
}

function shaped(cited: Cited, decisions: DecisionsFile): OrderCited {
  const at = (cited.kind === "note" || cited.kind === "review") && cited.cycle !== undefined ? { cycle: cited.cycle } : {};
  if (cited.kind === "decision") {
    const { group, state, text, accept, status } = cited.record;
    const replaced = decisions.replaced.filter((row) => row.id === cited.id && row.group === group).at(-1);
    const changed = isWithdrawn(cited.record) ? `withdrawn, its status: ${status}` : replaced === undefined ? undefined : `replaced ${replaced.replaced}: ${replaced.why}`;
    return { id: cited.id, of: "decision", group, state, text, ...(accept === undefined ? {} : { accept }), ...marksOf(cited.record), ...(changed === undefined ? {} : { changed }) };
  }
  if (cited.kind === "entry") {
    const { kind, title, text, retiredAt, retiredWhy } = cited.record;
    return { id: cited.id, of: "entry", kind, title, text, ...(retiredAt === undefined ? {} : { changed: `retired at ${retiredAt}${retiredWhy === undefined ? "" : `: ${retiredWhy}`}` }) };
  }
  if (cited.kind === "question") {
    const { question, meanwhile } = cited.record;
    const answered = "decision" in cited.record ? cited.record : undefined;
    return { id: cited.id, of: "question", question, meanwhile, ...(answered === undefined ? {} : { answer: { decision: answered.decision, ...(answered.said === undefined ? {} : { said: answered.said }), at: answered.answeredAt } }) };
  }
  if (cited.kind === "note") return { id: cited.id, of: "note", from: cited.record.from.track, text: cited.record.text, ...(cited.record.doneAt === undefined ? {} : { changed: `done at ${cited.record.doneAt}` }), ...at };
  const { milestone, task, verdict, summary } = cited.record;
  return { id: cited.id, of: "review", milestone, task, verdict, summary, ...at };
}

function inOrder(ids: readonly string[], lookup: Lookup, decisions: DecisionsFile): OrderCited[] {
  const unread = lookup.problems.length === 0 ? "no record has this id now" : `could not be read: ${lookup.problems.join("; ")}`;
  return ids.flatMap((id): OrderCited[] => {
    const found = lookup.found.filter((one) => one.id === id);
    return found.length === 0 ? [{ id, missing: unread }] : found.map((one) => shaped(one, decisions));
  });
}

function prefixWithin<T>(items: readonly T[], used: number, room: number): number {
  const ends = items.map((one) => JSON.stringify(one).length + 1).reduce<number[]>((all, size) => [...all, (all.at(-1) ?? used) + size], []);
  const past = ends.findIndex((end) => end > room);
  return past < 0 ? items.length : past;
}

interface Fitted {
  cited: OrderCited[];
  leftOut: string[];
  rules: BriefRule[];
  rulesLeftOut: string[];
  history: HistoryRow[];
  historyLeftOut: number;
}

function fitted(cited: readonly OrderCited[], rules: readonly BriefRule[], history: readonly HistoryRow[], room: number): Fitted {
  const ruleCount = prefixWithin(rules, 2, room);
  const keptRules = rules.slice(0, ruleCount);
  const citedUsed = JSON.stringify(keptRules).length + 2;
  const citedCount = prefixWithin(cited, citedUsed, room);
  const keptCited = cited.slice(0, citedCount);
  const historyCount = prefixWithin(history, citedUsed + JSON.stringify(keptCited).length, room);
  return { cited: keptCited, leftOut: [...new Set(cited.slice(citedCount).map((one) => one.id))], rules: keptRules, rulesLeftOut: rules.slice(ruleCount).map((rule) => rule.id), history: history.slice(0, historyCount), historyLeftOut: history.length - historyCount };
}

async function historyFor(repo: Repo, track: string): Promise<HistoryRow[] | undefined> {
  const paths = repo.config.tracks.find((one) => one.name === track)?.paths ?? [];
  return paths.length === 0 ? undefined : (await historyOf(repo, paths, ORDER_HISTORY)).rows;
}

async function changedFiles(repo: Repo, rows: Awaited<ReturnType<typeof branches>>, branch: string): Promise<Set<string>> {
  const row = rows.find((one) => one.branch === branch);
  if (row === undefined) return new Set();
  const committed = row.isMain ? "" : ((await gitOut(repo.root, ["diff", "--name-only", `${repo.config.mainBranch}...${row.branch}`])) ?? "");
  return new Set([...row.files.map((file) => file.path), ...committed.split("\n").filter((line) => line !== "")]);
}

async function overlapping(repo: Repo, session: Session, claims: readonly Claim[]): Promise<{ working: Working[]; others: number }> {
  const others = (await listSessions(repo)).filter((one) => one.id !== session.id);
  const rows = await branches(repo.root, repo.config.mainBranch).catch(() => []);
  const mine = await changedFiles(repo, rows, session.branch);
  const shared = await Promise.all(others.map(async (one) => [...(await changedFiles(repo, rows, one.branch))].some((path) => mine.has(path))));
  const working = others.filter((_, index) => shared[index] === true).map((one): Working => {
    const claim = claims.find((held) => held.sessionId === one.id);
    return { track: one.track, agent: one.agent, since: one.openedAt, ...(claim === undefined ? {} : { task: `${claim.milestone} / ${claim.task}` }) };
  });
  return { working, others: others.length - working.length };
}

export async function citedRecords(repo: Repo, ids: readonly string[]): Promise<OrderCited[]> {
  const unique = [...new Set(ids)];
  const decisions = (await tolerated(readDecisions(repo), EMPTY_DECISIONS)).value;
  return inOrder(unique, await findCited(repo, unique), decisions);
}

export async function orderBrief(repo: Repo, session: Session, options: OrderOptions = {}): Promise<OrderBrief> {
  const all = await readEntries(repo);
  const inForce = all.filter(isInForce);
  const claims = await listClaims(repo);
  const tasks = orderTasks(await new Records(repo).readLedger(), session.track, claims);
  const ids = [...new Set(tasks.flatMap((task) => task.cites ?? []))];
  const citedIds = new Set(ids);
  const ruleEntries = inRulebookOrder(inForce.filter((entry) => entry.kind === RULE));
  const rules = ruleEntries.map(({ id, section, title, text }): BriefRule => ({ id, ...(section === undefined ? {} : { section }), title, ...(WITH_TEXT.includes(section ?? "") || citedIds.has(id) ? { text } : {}) }));
  const history = await historyFor(repo, session.track);
  const fit = fitted(await citedRecords(repo, ids), rules, history ?? [], options.room ?? ORDER_ROOM);
  const handoff = await readHandoff(repo, session.track);
  const near = await overlapping(repo, session, claims);
  const lands = buildersLand(repo.config);
  return {
    level: "order",
    lands,
    ...(lands ? {} : { landing: COORDINATOR_LANDS }),
    trailer: trailerLine(tasks),
    track: { name: session.track, handoff: handoff.current ?? null, tasks },
    cited: fit.cited,
    ...(fit.leftOut.length === 0 ? {} : { citedLeftOut: { ids: fit.leftOut, read: READ_WHOLE } }),
    rules: fit.rules,
    ...(fit.rulesLeftOut.length === 0 ? {} : { rulesLeftOut: { ids: fit.rulesLeftOut, read: READ_RULES } }),
    ...(history === undefined ? {} : { history: fit.history }),
    ...(fit.historyLeftOut === 0 ? {} : { historyLeftOut: { count: fit.historyLeftOut, read: READ_HISTORY } }),
    entries: applying(repo, session.track, inForce).filter((entry) => !citedIds.has(entry.id)).map(({ id, kind, title }) => ({ id, kind, title })),
    ...near,
    rulebook: rulebookOf(all, ruleEntries.length),
    cycle: { n: (await readCycles(repo.recordsDir)).current },
  };
}
