import { describe, expect, test } from "vitest";
import { assertLandable, land } from "../../src/ledger/ops.ts";
import type { Ledger } from "../../src/schema/ledger.ts";

const resolve = async (commit: string): Promise<string> => commit.slice(0, 7);

const ledger: Ledger = {
  schema: 1,
  baseline: "d0ff4a5",
  milestones: [{ id: "M2", stage: "B", name: "reader", track: "api", weight: 1, tasks: [{ id: "5 the fix", track: "api", status: "planned", also: [] }] }],
  other: [],
};

describe("add with a near twin of a planned task", () => {
  test.each(["5 The Fix", " 5 the fix", "5 the fix  "])("is refused for %j, naming the planned one", async (asked) => {
    const said = `'${asked}' differs from '5 the fix' in M2 only by letter case or spaces at its ends; land it as '5 the fix'`;

    expect(() => assertLandable(ledger, { milestone: "M2", task: asked, add: true })).toThrow(said);
    await expect(land(ledger, { milestone: "M2", task: asked, commit: "abc1234", add: true }, resolve)).rejects.toThrow(said);
  });

  test("a new id is still added, and the planned one lands as itself", async () => {
    const added = await land(ledger, { milestone: "M2", task: "6 the docs", commit: "abc1234", add: true }, resolve);
    const itself = await land(ledger, { milestone: "M2", task: "5 the fix", commit: "abc1234", add: true }, resolve);

    expect(added.ledger.milestones[0]?.tasks.map((task) => task.id)).toEqual(["5 the fix", "6 the docs"]);
    expect(itself.ledger.milestones[0]?.tasks.map((task) => task.id)).toEqual(["5 the fix"]);
  });
});
