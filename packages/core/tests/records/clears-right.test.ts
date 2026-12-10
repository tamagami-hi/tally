import { describe, expect, test } from "vitest";
import { readReviews, recordReview, type ReviewInput } from "../../src/records/reviews.ts";
import { reviewing } from "../support/reviews.ts";

const fixOnDone = (commit: string): ReviewInput => ({ milestone: "B2", task: "done", commit, reviewer: "r", verdict: "fix", blocking: 1, summary: "one thing" });
const landOn = (task: string, commit: string): ReviewInput => ({ milestone: "B2", task, commit, reviewer: "r", verdict: "land", blocking: 0, summary: "it holds", clears: ["review-1"] });

describe("clearing another task's review", () => {
  test("from a session of another track is refused, saying who may, and nothing is written", async () => {
    const { repo, data, engine, head } = await reviewing();
    await recordReview(repo, data, fixOnDone(head));

    await expect(recordReview(repo, engine, landOn("T9 store", head))).rejects.toThrow("review-1 is a review of B2 'done' on track data, so only an operator session, a session of data or of its parent track clears it");
    expect((await readReviews(repo)).reviews).toHaveLength(1);
  });

  test("from an operator session, or a session of the cleared task's track, is accepted", async () => {
    const byOperator = await reviewing();
    await recordReview(byOperator.repo, byOperator.data, fixOnDone(byOperator.head));
    const byData = await reviewing();
    await recordReview(byData.repo, byData.data, fixOnDone(byData.head));

    expect((await recordReview(byOperator.repo, byOperator.operator, landOn("T9 store", byOperator.head))).cleared).toHaveLength(1);
    expect((await recordReview(byData.repo, byData.data, landOn("4 manifest", byData.head))).cleared).toHaveLength(1);
  });
});
