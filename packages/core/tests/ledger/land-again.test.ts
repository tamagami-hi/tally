import { describe, expect, test } from "vitest";
import { TallyError } from "../../src/errors.ts";
import { land } from "../../src/ledger/ops.ts";
import type { Ledger, Task } from "../../src/schema/ledger.ts";

const ON_MAIN = new Set(["aaa1111", "bbb2222", "ccc3333"]);

const resolve = async (commit: string): Promise<string> => {
  const short = commit.slice(0, 7);
  if (!ON_MAIN.has(short)) throw new TallyError(`${commit} is not on main yet; record it after it lands`);
  return short;
};

const ledgerWith = (task: Task): Ledger => ({
  schema: 1,
  baseline: "d0ff4a5",
  milestones: [{ id: "M2", stage: "B", name: "store", track: "api", weight: 1, tasks: [task] }],
  other: [],
});

const landedTask = (commit: string, also: string[] = []): Task => ({ id: "5 the fix", track: "api", status: "landed", commit, also, landedAt: "2026-12-01T10:00:00.000Z" });

const taskOf = (ledger: Ledger): Task => ledger.milestones[0]!.tasks[0]!;

describe("a second landing on a landed task", () => {
  test("keeps the earlier commit in also when it is on main, and says so", async () => {
    const result = await land(ledgerWith(landedTask("aaa1111")), { milestone: "M2", task: "5 the fix", commit: "bbb2222", at: "2026-12-02T10:00:00.000Z" }, resolve);

    expect(taskOf(result.ledger)).toMatchObject({ commit: "bbb2222", also: ["aaa1111"], landedAt: "2026-12-01T10:00:00.000Z" });
    expect(result.message).toBe("M2 '5 the fix': landed at bbb2222; its earlier commit aaa1111 is kept in also");
  });

  test("keeps what also held, beside the earlier commit", async () => {
    const result = await land(ledgerWith(landedTask("aaa1111", ["ccc3333"])), { milestone: "M2", task: "5 the fix", commit: "bbb2222" }, resolve);

    expect(taskOf(result.ledger).also).toEqual(["aaa1111", "ccc3333"]);
  });

  test("an earlier commit the landing itself names in also is no earlier landing, so nothing is said of it", async () => {
    const result = await land(ledgerWith(landedTask("aaa1111")), { milestone: "M2", task: "5 the fix", commit: "bbb2222", also: ["aaa1111"] }, resolve);

    expect(taskOf(result.ledger)).toMatchObject({ commit: "bbb2222", also: ["aaa1111"], landedAt: "2026-12-01T10:00:00.000Z" });
    expect(result.message).toBe("M2 '5 the fix': landed at bbb2222");
  });

  test("the same commit twice changes nothing", async () => {
    const before = ledgerWith(landedTask("aaa1111", ["ccc3333"]));

    const result = await land(before, { milestone: "M2", task: "5 the fix", commit: "aaa1111" }, resolve);

    expect(taskOf(result.ledger)).toEqual(taskOf(before));
    expect(result.message).toBe("M2 '5 the fix': landed at aaa1111");
  });

  test("drops an earlier commit that is not on main and names it", async () => {
    const result = await land(ledgerWith(landedTask("dead999")), { milestone: "M2", task: "5 the fix", commit: "bbb2222" }, resolve);

    expect(taskOf(result.ledger)).toMatchObject({ commit: "bbb2222", also: [] });
    expect(result.message).toBe("M2 '5 the fix': landed at bbb2222; its earlier commit dead999 is not on main, so it is dropped");
  });

  test("a landing at a commit that also held does not keep it twice", async () => {
    const result = await land(ledgerWith(landedTask("aaa1111", ["bbb2222"])), { milestone: "M2", task: "5 the fix", commit: "bbb2222" }, resolve);

    expect(taskOf(result.ledger)).toMatchObject({ commit: "bbb2222", also: ["aaa1111"] });
  });
});
