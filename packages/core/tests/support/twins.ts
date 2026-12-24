import { decisionsPath, readDecisions } from "../../src/records/decisions.ts";
import { writeJsonAtomic } from "../../src/store/json.ts";
import type { Repo } from "../../src/store/records.ts";

export async function heldTwice(repo: Repo, id: string, group: string, text = `also ${id}`): Promise<void> {
  const file = await readDecisions(repo);
  await writeJsonAtomic(decisionsPath(repo), { ...file, decisions: [...file.decisions, { id, group, text, since: "2026-11-01", status: "in force", state: "in force", by: "operator", on: "2026-11-01T00:00:00.000Z" }] });
}
