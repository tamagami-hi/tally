import { gitOut } from "../git/run.ts";
import { isUnder } from "../land/paths.ts";
import { SHORT } from "../ledger/items.ts";
import { refOf } from "../ledger/refs.ts";
import { closedLedgersByCycle } from "../records/cited.ts";
import type { Ledger } from "../schema/ledger.ts";
import { changedFiles } from "../status/overlaps.ts";
import { Records, type Repo } from "../store/records.ts";

export const MOST_TASKS = 15;
export const MOST_COMMITS_READ = 300;
export const MOST_TRACK_FILES = 20;

export interface HistoryRow {
  task?: string;
  other?: string;
  commit: string;
  on: string;
  cites?: string[];
  cycle?: number;
}

export interface History {
  rows: HistoryRow[];
  total: number;
}

export interface TrackChange {
  track: string;
  files: string[];
  more?: number;
}

type Home = Omit<HistoryRow, "commit" | "on">;

const END_OF_COMMIT = "\0";
const END_OF_FIELD = "\u001f";

type Homes = ReadonlyMap<string, readonly Home[]>;

function homesIn(ledger: Ledger, cycle: number | undefined, into: Homes): Homes {
  const at = cycle === undefined ? {} : { cycle };
  const entries: [string, Home][] = [
    ...ledger.other.map((entry): [string, Home] => [entry.commit.slice(0, SHORT), { other: entry.note, ...at }]),
    ...ledger.milestones.flatMap((milestone) => milestone.tasks.flatMap((task) => [task.commit, ...task.also].flatMap((commit): [string, Home][] => (commit === undefined ? [] : [[commit.slice(0, SHORT), { task: refOf(milestone.id, task.id), ...(task.cites === undefined ? {} : { cites: task.cites }), ...at }]])))),
  ];
  const gathered = new Map(into);
  for (const [commit, home] of entries) gathered.set(commit, [...(gathered.get(commit) ?? []), home]);
  return gathered;
}

async function homes(repo: Repo): Promise<Homes> {
  const closed = await closedLedgersByCycle(repo);
  const current = homesIn(await new Records(repo).readLedger(), undefined, new Map());
  return closed.ledgers.reduce((sum, { n, ledger }) => homesIn(ledger, n, sum), current);
}

const rowOf = (home: Home, commit: string, on: string): HistoryRow => ({ ...(home.task === undefined ? {} : { task: home.task }), ...(home.other === undefined ? {} : { other: home.other }), commit, on, ...(home.cites === undefined ? {} : { cites: home.cites }), ...(home.cycle === undefined ? {} : { cycle: home.cycle }) });

async function touching(repo: Repo, files: readonly string[]): Promise<{ commit: string; on: string }[]> {
  if (files.length === 0) return [];
  const out = await gitOut(repo.root, ["--literal-pathspecs", "log", "-z", "--abbrev=7", `--format=%h${END_OF_FIELD}%cs`, `--max-count=${MOST_COMMITS_READ}`, repo.config.mainBranch, "--", ...files]);
  return (out ?? "").split(END_OF_COMMIT).filter((entry) => entry !== "").map((entry) => {
    const [commit = "", on = ""] = entry.replace(/^\n/, "").split(END_OF_FIELD);
    return { commit, on };
  });
}

export async function historyOf(repo: Repo, files: readonly string[], most = MOST_TASKS): Promise<History> {
  const known = await homes(repo);
  let seen: ReadonlySet<string> = new Set();
  let rows: HistoryRow[] = [];
  for (const { commit, on } of await touching(repo, files)) {
    for (const home of known.get(commit.slice(0, SHORT)) ?? []) {
      const key = home.task === undefined ? `${commit} other` : `${home.task} ${home.cycle ?? ""}`;
      if (seen.has(key)) continue;
      seen = new Set([...seen, key]);
      rows = [...rows, rowOf(home, commit, on)];
    }
  }
  return { rows: rows.slice(0, most), total: rows.length };
}

export async function tracksChanging(repo: Repo, files: readonly string[]): Promise<TrackChange[]> {
  const changes = await Promise.all(repo.config.tracks.map(async (track) => ({ track: track.name, changed: (await changedFiles(repo, track.name)).filter((file) => isUnder(files, file)) })));
  return changes.filter((one) => one.changed.length > 0).map(({ track, changed }) => ({ track, files: changed.slice(0, MOST_TRACK_FILES), ...(changed.length > MOST_TRACK_FILES ? { more: changed.length - MOST_TRACK_FILES } : {}) })).sort((a, b) => a.track.localeCompare(b.track));
}
