import { refOf } from "../ledger/refs.ts";
import { judgeNames } from "../ledger/trailers.ts";
import { branchNames } from "../land/named-join.ts";
import type { Ledger } from "../schema/ledger.ts";
import type { Repo } from "../store/records.ts";
import type { MilestoneRow } from "./summary.ts";

export interface Built {
  commit: string;
  track: string;
  at: string;
}

function notLanded(ledger: Ledger): ReadonlySet<string> {
  return new Set(ledger.milestones.flatMap((milestone) => milestone.tasks.filter((task) => task.status !== "landed").map((task) => refOf(milestone.id, task.id))));
}

const isNewer = (one: Built, than: Built | undefined): boolean => than === undefined || Date.parse(one.at) > Date.parse(than.at);

export async function builtTasks(repo: Repo, ledger: Ledger): Promise<Map<string, Built>> {
  const found = new Map<string, Built>();
  if (repo.cycle !== undefined) return found;
  const waiting = notLanded(ledger);
  for (const track of repo.config.tracks) {
    for (const one of await branchNames(repo, track.branch)) {
      const verdict = judgeNames(ledger, one.names);
      if (verdict.kind !== "tasks") continue;
      const built = { commit: one.commit, track: track.name, at: one.at };
      for (const ref of verdict.refs.map((named) => refOf(named.milestone, named.task)).filter((key) => waiting.has(key))) {
        if (isNewer(built, found.get(ref))) found.set(ref, built);
      }
    }
  }
  return found;
}

export function withBuilt(rows: readonly MilestoneRow[], built: ReadonlyMap<string, Built>): MilestoneRow[] {
  return rows.map((row) => {
    const tasks = row.tasks.map((task) => {
      const one = built.get(refOf(row.id, task.id));
      return one === undefined ? task : { ...task, built: one };
    });
    const count = tasks.filter((task) => task.built !== undefined).length;
    return { ...row, tasks, ...(count === 0 ? {} : { builtCount: count }) };
  });
}

export const builtSaid = (row: Pick<MilestoneRow, "builtCount">): string => (row.builtCount === undefined ? "" : `, ${row.builtCount} built`);
