import { join } from "node:path";
import { messageOf } from "../errors.ts";
import { ledgerSchema, type Milestone } from "../schema/ledger.ts";
import { readJson } from "../store/json.ts";
import type { Repo } from "../store/records.ts";
import { isPresent } from "../tracks/file.ts";
import { cycleDir, readCycles } from "./file.ts";

export interface Archived {
  milestones: Milestone[];
  problems: string[];
}

const NONE: Archived = { milestones: [], problems: [] };

async function archivedIn(repo: Repo, n: number): Promise<Archived> {
  const path = join(cycleDir(repo.recordsDir, n), "ledger.json");
  if (!(await isPresent(path))) return NONE;
  try {
    return { milestones: (await readJson(path, ledgerSchema)).milestones, problems: [] };
  } catch (error: unknown) {
    return { milestones: [], problems: [`cycle ${n}'s ledger cannot be read, so its milestones are not counted in the stages' shares: ${messageOf(error)}`] };
  }
}

export async function archivedMilestones(repo: Repo): Promise<Archived> {
  if (repo.cycle !== undefined) return NONE;
  const found: Archived[] = [];
  for (const { n } of (await readCycles(repo.recordsDir)).cycles) found.push(await archivedIn(repo, n));
  return { milestones: found.flatMap((one) => one.milestones), problems: found.flatMap((one) => one.problems) };
}
