import { TallyError } from "../errors.ts";
import type { Ledger } from "../schema/ledger.ts";
import { listClaims } from "../state/claims.ts";
import type { Repo } from "../store/records.ts";
import type { PlanInput } from "./ops.ts";

function movingIds(ledger: Ledger, input: PlanInput): string[] {
  const milestone = ledger.milestones.find((one) => one.id === input.milestone);
  if (milestone === undefined) return [];
  const named = input.tasks.map((entry) => (typeof entry === "string" ? entry : entry.id));
  return milestone.tasks.filter((task) => named.includes(task.id) && task.track !== input.track).map((task) => task.id);
}

export async function assertMovable(repo: Repo, ledger: Ledger, input: PlanInput): Promise<void> {
  if (input.move !== true) return;
  const ids = movingIds(ledger, input);
  if (ids.length === 0) return;
  const held = (await listClaims(repo)).find((claim) => claim.milestone === input.milestone && ids.includes(claim.task));
  if (held !== undefined) throw new TallyError(`'${held.task}' in ${input.milestone} is claimed by ${held.agent} on track ${held.track}, so it is not moved; move it once the claim is released`);
}
