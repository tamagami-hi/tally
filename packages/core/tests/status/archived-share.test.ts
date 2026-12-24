import { describe, expect, test } from "vitest";
import { archivedMilestones } from "../../src/cycles/archived.ts";
import { closeCycle } from "../../src/cycles/close.ts";
import { cycleView } from "../../src/cycles/view.ts";
import { collect } from "../../src/status/collect.ts";
import { summarize } from "../../src/status/summary.ts";
import type { Ledger } from "../../src/schema/ledger.ts";
import { Records } from "../../src/store/records.ts";
import { standingNow } from "../../src/views/claude.ts";
import { AT, cycling } from "../support/cycling.ts";

const stages = [
  { id: "A", name: "first", weight: 1 },
  { id: "B", name: "second", weight: 1 },
  { id: "C", name: "third", weight: 2 },
];

const ledger: Ledger = {
  schema: 1,
  baseline: "d0ff4a5",
  milestones: [{ id: "B2", stage: "B", name: "open", track: "api", weight: 1, tasks: [
    { id: "1 one", track: "api", status: "landed", commit: "aaa1111", also: [] },
    { id: "2 two", track: "api", status: "planned", also: [] },
  ] }],
  other: [],
};

const onMain = async (): Promise<boolean> => true;

describe("a stage's share with the milestones closed cycles archived", () => {
  test("a stage whose milestones were all archived reads 100%, and one that never had a milestone 0%", async () => {
    const summary = await summarize(ledger, stages, onMain, [], [{ stage: "A", weight: 3 }]);

    expect(summary.stagePct["A"]).toBe(1);
    expect(summary.stagePct["C"]).toBe(0);
  });

  test("a stage half archived and half open reads the weighted share, and the overall figure follows", async () => {
    const summary = await summarize(ledger, stages, onMain, [], [{ stage: "A", weight: 3 }, { stage: "B", weight: 3 }]);

    expect(summary.stagePct["B"]).toBeCloseTo((3 + 1 * 0.5) / 4);
    expect(summary.overall).toBeCloseTo((1 * 1 + 1 * 0.875 + 2 * 0) / 4);
  });

  test("without archives the shares read as before", async () => {
    const summary = await summarize(ledger, stages, onMain);

    expect(summary.stagePct).toEqual({ A: 0, B: 0.5, C: 0 });
  });
});

describe("the archived milestones of a repository", () => {
  test("are read from each closed cycle, and a closed cycle's own view counts none", async () => {
    const { repo, operator } = await cycling();
    await closeCycle(repo, operator, { summary: "done", said: "close it" }, AT);

    const archived = await archivedMilestones(repo);
    const inView = await archivedMilestones(await cycleView(repo, 1));

    expect(archived.milestones.map((one) => one.id)).toEqual(["A1"]);
    expect(archived.problems).toEqual([]);
    expect(inView).toEqual({ milestones: [], problems: [] });
  });

  test("the board, the status and the standing block count them, so a closed stage reads 100%", async () => {
    const { repo, operator } = await cycling();
    await closeCycle(repo, operator, { summary: "done", said: "close it" }, AT);

    const status = await collect(repo, await new Records(repo).readLedger());

    expect(status.stagePct["B"]).toBe(1);
    expect(await standingNow(repo)).toContain("stage B widen 100%");
  });
});
