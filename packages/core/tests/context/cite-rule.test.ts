import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { sessionBrief } from "../../src/context/brief.ts";
import { putEntry } from "../../src/context/entries.ts";
import type { OrderBrief } from "../../src/context/order.ts";
import { plan } from "../../src/ledger/ops.ts";
import { assertCited } from "../../src/records/cited.ts";
import { openSession } from "../../src/state/sessions.ts";
import { Records } from "../../src/store/records.ts";
import { cycling } from "../support/cycling.ts";

const SIXTH = "A refusal says what to do.";

async function sixRules() {
  const made = await cycling();
  for (let n = 1; n <= 5; n += 1) await putEntry(made.repo, made.operator, { kind: "rule", title: `Rule ${n}`, text: `The rule numbered ${n}.`, section: "working", source: "the operator" });
  await putEntry(made.repo, made.operator, { kind: "rule", title: "Refusals teach", text: SIXTH, section: "working", source: "the operator" });
  return made;
}

describe("a task that cites a rule", () => {
  test("cites rule-6 by its id, and the work order quotes it word for word", async () => {
    const { repo, root } = await sixRules();

    await expect(assertCited(repo, ["rule-6"])).resolves.toBeUndefined();
    await new Records(repo).update((ledger) => plan(ledger, { milestone: "A2", track: "eng", tasks: [{ id: "3 refusals", cites: ["rule-6"] }] }));
    const eng = await openSession(repo, { worktree: join(root, ".temp/worktrees/eng"), agent: "kiro" });
    const order = (await sessionBrief(repo, eng, "order")) as OrderBrief;

    expect((order.rules ?? []).find((rule) => rule.id === "rule-6")?.text).toBe(SIXTH);
  });

  test("an id that is a kind and a number in another spelling is answered with the id's form, and the list names a rule", async () => {
    const { repo } = await sixRules();

    await expect(assertCited(repo, ["rule 6", "Rule6", "dec_3"])).rejects.toThrow("no record has the id rule 6, Rule6, dec_3; a task cites a decision, a rule or another context entry, a question, a note or a review by its id; written as ids: 'rule 6' is rule-6, 'Rule6' is rule-6, 'dec_3' is DEC-3");
    await expect(assertCited(repo, ["rule-99"])).rejects.toThrow(/^no record has the id rule-99; a task cites a decision, a rule or another context entry, a question, a note or a review by its id$/);
  });
});
