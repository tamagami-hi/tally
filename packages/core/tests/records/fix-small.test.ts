import { describe, expect, test } from "vitest";
import { contextPack } from "../../src/context/pack.ts";
import { needingText } from "../../src/ledger/review-gaps.ts";
import { appendBuildlog } from "../../src/records/buildlog.ts";
import { recordReview } from "../../src/records/reviews.ts";
import { reviewing } from "../support/reviews.ts";
import { makeTracked } from "../support/tracked.ts";

describe("an amend that changes nothing (6c)", () => {
  test("is refused when it gives only a title or a date equal to the section's", async () => {
    const { repo } = await makeTracked();
    await appendBuildlog(repo, { group: "web", milestone: "M2", title: "The pages", date: "2026-12-01", built: "the pages" });
    const nothing = "the amend adds nothing to web's section for M2: give markdown, new commits, a field, a title or a date";

    await expect(appendBuildlog(repo, { group: "web", milestone: "M2", amend: true, title: "The pages" })).rejects.toThrow(nothing);
    await expect(appendBuildlog(repo, { group: "web", milestone: "M2", amend: true, date: "2026-12-01" })).rejects.toThrow(nothing);
  });
});

describe("a cleared task, as tally shows it (6e)", () => {
  test("context_pack names the review that cleared the task's newest review, and the gap names both ways to close a blocking review", async () => {
    const { repo, data, head } = await reviewing();
    const fix = await recordReview(repo, data, { milestone: "B2", task: "done", commit: head, reviewer: "r", verdict: "fix", blocking: 1, summary: "s" });
    await recordReview(repo, data, { milestone: "B2", task: "4 manifest", commit: head, reviewer: "r", verdict: "land", blocking: 0, summary: "s", clears: [fix.review.id] });

    const pack = await contextPack(repo, { level: "task", milestone: "B2", task: "done" });

    expect(pack.parts["reviews"]).toEqual([{ id: "review-1", verdict: "fix", blocking: 1, clearedBy: "review-2" }]);
    expect(pack.text).toContain("- review-1: fix, 1 blocking, cleared by review-2");
    expect(needingText({ milestone: "B2", task: "done", latest: fix.review })).toBe("B2 'done' has review-1 with 1 blocking finding and no later review: record a follow-up review of this task with review_record (follows: review-1), or, where the fix landed as another task, name review-1 in clears on that task's land review");
  });
});
