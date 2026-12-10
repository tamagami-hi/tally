import { describe, expect, test } from "vitest";
import { findGaps } from "../../src/ledger/gaps.ts";
import { editMilestone } from "../../src/ledger/milestone-edit.ts";
import { plan } from "../../src/ledger/ops.ts";
import type { Ledger } from "../../src/schema/ledger.ts";

const BY = { track: "main", agent: "operator" };
const AT = "2026-12-11T10:00:00.000Z";

const ledger = (delivers = [{ id: "csv", what: "the CSV reader" }]): Ledger => ({
  schema: 1,
  baseline: "abc1234",
  other: [],
  milestones: [{ id: "M2", stage: "B", name: "readers", track: "web", weight: 1, delivers, tasks: [{ id: "1 csv", track: "web", status: "planned", also: [], covers: ["csv"] }] }],
});

describe("milestone_edit with delivers", () => {
  test("adds the deliverables, which the ledger then lists as uncovered, and says what it added", () => {
    const { ledger: edited, message } = editMilestone(ledger(), { milestone: "M2", delivers: [{ id: "json", what: "the JSON reader", paths: ["src/json"] }, { id: "xml", what: "the XML reader" }] }, BY, AT);

    expect(edited.milestones[0]?.delivers).toEqual([{ id: "csv", what: "the CSV reader" }, { id: "json", what: "the JSON reader", paths: ["src/json"] }, { id: "xml", what: "the XML reader" }]);
    expect(message).toBe("M2: delivers 2 more: json, xml");
    expect(findGaps(edited).map((gap) => gap.text).filter((text) => text.includes("no task covers it"))).toHaveLength(2);
  });

  test("refuses an id the milestone already has, and an id in both drop and delivers", () => {
    expect(() => editMilestone(ledger(), { milestone: "M2", delivers: [{ id: "csv", what: "again" }] }, BY, AT)).toThrow("M2 already delivers 'csv'; give the new deliverable another id");
    expect(() => editMilestone(ledger(), { milestone: "M2", drop: [{ id: "csv", why: "no" }], delivers: [{ id: "csv", what: "again" }] }, BY, AT)).toThrow("M2: csv is in both drop and delivers; give it in one");
  });

  test("refuses delivers on a built milestone", () => {
    const built = { ...ledger(), milestones: ledger().milestones.map((one) => ({ ...one, built: "2026-12-01" })) };

    expect(() => editMilestone(built, { milestone: "M2", delivers: [{ id: "json", what: "the JSON reader" }] }, BY, AT)).toThrow("M2 is already built");
  });

  test("applies drop and delivers in one call", () => {
    const { ledger: edited, message } = editMilestone(ledger([{ id: "csv", what: "the CSV reader" }, { id: "tsv", what: "the TSV reader" }]), { milestone: "M2", drop: [{ id: "tsv", why: "folded into csv" }], delivers: [{ id: "json", what: "the JSON reader" }] }, BY, AT);

    expect(edited.milestones[0]?.delivers?.map((one) => ({ id: one.id, dropped: one.dropped !== undefined }))).toEqual([{ id: "csv", dropped: false }, { id: "tsv", dropped: true }, { id: "json", dropped: false }]);
    expect(message).toBe("M2: dropped tsv (folded into csv); delivers 1 more: json");
  });

  test("an edit that gives nothing is refused, naming delivers among what it takes", () => {
    expect(() => editMilestone(ledger(), { milestone: "M2" }, BY, AT)).toThrow("give name, waits, drop or delivers: nothing would change M2");
  });

  test("the refusal for a cover the milestone does not deliver names milestone_edit", () => {
    expect(() => plan(ledger([]), { milestone: "M2", track: "web", tasks: [{ id: "5", covers: ["x"] }] })).toThrow("M2 delivers no 'x'; it delivers: nothing yet, add deliverables with milestone_edit and delivers");
  });
});
