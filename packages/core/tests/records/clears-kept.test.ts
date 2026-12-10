import { describe, expect, test } from "vitest";
import { closeCycle } from "../../src/cycles/close.ts";
import { cycleView } from "../../src/cycles/view.ts";
import { readReviews, recordReview, reviewStateOf, type ReviewInput } from "../../src/records/reviews.ts";
import type { Repo } from "../../src/store/records.ts";
import { AT, cycling } from "../support/cycling.ts";
import { CLOSE_INPUT } from "../support/pending.ts";
import { reviewing } from "../support/reviews.ts";

const READ = { milestone: "A1", task: "1 read" };
const WRITE = { milestone: "A2", task: "2 write" };
const review = (on: { milestone: string; task: string }, verdict: "fix" | "land", commit: string, clears?: string[]): ReviewInput => ({ ...on, commit, reviewer: "a reader", verdict, blocking: verdict === "fix" ? 1 : 0, summary: verdict === "fix" ? "one thing to fix" : "it holds", ...(clears === undefined ? {} : { clears }) });

const stateIn = async (repo: Repo, on: { milestone: string; task: string }) => reviewStateOf((await readReviews(repo)).reviews, on.milestone, on.task);

describe("a clearing kept on the cleared review", () => {
  test("survives a close that archives the clearing review's milestone and carries the cleared task's", async () => {
    const { repo, operator, landed } = await cycling();
    const fix = await recordReview(repo, operator, review(WRITE, "fix", landed), AT);
    await recordReview(repo, operator, review(READ, "land", landed, [fix.review.id]), AT);

    await closeCycle(repo, operator, CLOSE_INPUT, AT);

    expect(await stateIn(repo, WRITE)).toMatchObject({ state: "clear", latest: { id: fix.review.id } });
  });

  test("survives a close that archives the cleared task's milestone, in that cycle's view", async () => {
    const { repo, operator, landed } = await cycling();
    const fix = await recordReview(repo, operator, review(READ, "fix", landed), AT);
    const clearing = await recordReview(repo, operator, review(WRITE, "land", landed, [fix.review.id]), AT);

    await closeCycle(repo, operator, CLOSE_INPUT, AT);

    expect(await stateIn(await cycleView(repo, 1), READ)).toMatchObject({ state: "clear", clearedBy: clearing.review.id });
  });

  test("is written on the cleared review, and the clearing review keeps what it said", async () => {
    const { repo, data, head } = await reviewing();
    await recordReview(repo, data, { milestone: "B2", task: "done", commit: head, reviewer: "r", verdict: "fix", blocking: 1, summary: "s" });

    await recordReview(repo, data, { milestone: "B2", task: "4 manifest", commit: head, reviewer: "r", verdict: "land", blocking: 0, summary: "s", clears: ["review-1"] });

    expect((await readReviews(repo)).reviews.map(({ id, clears, clearedBy }) => ({ id, clears, clearedBy }))).toEqual([{ id: "review-1", clears: undefined, clearedBy: "review-2" }, { id: "review-2", clears: ["review-1"], clearedBy: undefined }]);
  });

  test("an already cleared review is refused in clears", async () => {
    const { repo, data, head } = await reviewing();
    const on = (task: string, verdict: "fix" | "land", clears?: string[]): ReviewInput => ({ milestone: "B2", task, commit: head, reviewer: "r", verdict, blocking: verdict === "fix" ? 1 : 0, summary: "s", ...(clears === undefined ? {} : { clears }) });
    await recordReview(repo, data, on("done", "fix"));
    await recordReview(repo, data, on("4 manifest", "land", ["review-1"]));

    await expect(recordReview(repo, data, on("5 transcoder", "land", ["review-1"]))).rejects.toThrow("review-1 is already cleared by review-2");
    expect((await readReviews(repo)).reviews).toHaveLength(2);
  });

  test("a clearing stands when the clearing task is later reviewed fix", async () => {
    const { repo, data, head } = await reviewing();
    const on = (task: string, verdict: "fix" | "land", clears?: string[]): ReviewInput => ({ milestone: "B2", task, commit: head, reviewer: "r", verdict, blocking: verdict === "fix" ? 1 : 0, summary: "s", ...(clears === undefined ? {} : { clears }) });
    await recordReview(repo, data, on("done", "fix"));
    await recordReview(repo, data, on("4 manifest", "land", ["review-1"]));

    await recordReview(repo, data, on("4 manifest", "fix"));

    expect((await stateIn(repo, { milestone: "B2", task: "done" })).state).toBe("clear");
    expect((await stateIn(repo, { milestone: "B2", task: "4 manifest" })).state).toBe("open");
  });
});
