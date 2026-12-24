import { describe, expect, test } from "vitest";
import { assertMovable } from "../../src/ledger/moving.ts";
import { plan } from "../../src/ledger/ops.ts";
import type { Ledger, Task } from "../../src/schema/ledger.ts";
import { claimTask } from "../../src/state/claims.ts";
import { opening } from "../support/opening.ts";

const carrying: Task = {
  id: "5 the fix",
  track: "web",
  status: "landed",
  commit: "aaa1111",
  also: ["bbb2222"],
  brief: "mend the reader",
  paths: ["web/reader"],
  cites: ["DEC-3"],
  deferred: [{ what: "the docs", to: "M2:6 the docs" }],
};

const ledger = (): Ledger => ({
  schema: 1,
  baseline: "d0ff4a5",
  milestones: [{ id: "M2", stage: "B", name: "reader", track: "web+api", weight: 1, tasks: [carrying, { id: "6 the docs", track: "web", status: "planned", also: [] }] }],
  other: [],
});

const taskOf = (result: { ledger: Ledger }, id: string): Task | undefined => result.ledger.milestones[0]?.tasks.find((task) => task.id === id);

describe("task_plan with move", () => {
  test("moves a task of another track to the call's track with everything it carries", () => {
    const moved = plan(ledger(), { milestone: "M2", track: "api", tasks: ["5 the fix"], move: true });

    expect(taskOf(moved, "5 the fix")).toEqual({ ...carrying, track: "api" });
    expect(moved.message).toBe("M2: planned 0 new task(s); moved 5 the fix to track api");
  });

  test("sets the details it is given on the task it moves, and plans a new task beside it", () => {
    const moved = plan(ledger(), { milestone: "M2", track: "api", tasks: [{ id: "6 the docs", brief: "write them" }, "7 new"], move: true });

    expect(taskOf(moved, "6 the docs")).toEqual({ id: "6 the docs", track: "api", status: "planned", also: [], brief: "write them" });
    expect(moved.message).toBe("M2: planned 1 new task(s): 7 new; moved 6 the docs to track api");
  });

  test("without move leaves another track's task where it is, as before", () => {
    const kept = plan(ledger(), { milestone: "M2", track: "api", tasks: ["5 the fix"] });

    expect(taskOf(kept, "5 the fix")?.track).toBe("web");
    expect(kept.message).toBe("M2: planned 0 new task(s)");
  });
});

describe("a move of a claimed task", () => {
  test("is refused, naming who holds it", async () => {
    const { repo, data } = await opening();
    const held = await claimTask(repo, data, ledgerOf(), "B2", "4 manifest");

    await expect(assertMovable(repo, ledgerOf(), { milestone: "B2", track: "engine", tasks: ["4 manifest"], move: true })).rejects.toThrow(`'4 manifest' in B2 is claimed by ${held.agent} on track data, so it is not moved; move it once the claim is released`);
    await expect(assertMovable(repo, ledgerOf(), { milestone: "B2", track: "engine", tasks: ["5 transcoder"], move: true })).resolves.toBeUndefined();
  });
});

function ledgerOf(): Ledger {
  return {
    schema: 1,
    baseline: "d0ff4a5",
    milestones: [{ id: "B2", stage: "B", name: "store", track: "data+engine", weight: 1, tasks: [
      { id: "4 manifest", track: "data", status: "planned", also: [] },
      { id: "5 transcoder", track: "data", status: "planned", also: [] },
    ] }],
    other: [],
  };
}
