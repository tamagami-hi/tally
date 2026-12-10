import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { cycleDir, cyclesPath } from "../../src/cycles/file.ts";
import { needingReview } from "../../src/ledger/review-gaps.ts";
import { readReviews, recordReview, reviewStateOf, reviewsPath, type ReviewInput } from "../../src/records/reviews.ts";
import { Records, type Repo } from "../../src/store/records.ts";
import { landedAt, reviewing, LANDED_AT } from "../support/reviews.ts";

const blocking = (task: string, verdict: "fix" | "stop" = "fix"): Omit<ReviewInput, "commit"> => ({ milestone: "B2", task, reviewer: "a reader", verdict, blocking: 2, summary: "two things to fix" });
const landing = (task: string, clears?: string[]): Omit<ReviewInput, "commit"> => ({ milestone: "B2", task, reviewer: "a reader", verdict: "land", blocking: 0, summary: "the fix holds", ...(clears === undefined ? {} : { clears }) });

async function stateOf(repo: Repo, task: string) {
  return reviewStateOf((await readReviews(repo)).reviews, "B2", task);
}

async function needing(repo: Repo): Promise<string[]> {
  return needingReview(await new Records(repo).readLedger(), (await readReviews(repo)).reviews, repo.config.reviews).map((one) => one.task);
}

describe("a land review that clears another task's findings", () => {
  test("leaves that task clear, names the review that cleared it, and takes it off the tasks that need a review", async () => {
    const { repo, data, head } = await reviewing();
    await recordReview(repo, data, { ...blocking("done"), commit: head });

    const answer = await recordReview(repo, data, { ...landing("4 manifest", ["review-1"]), commit: head });

    expect(answer.cleared).toEqual([{ review: "review-1", milestone: "B2", task: "done" }]);
    expect(answer.review.clears).toEqual(["review-1"]);
    expect(await stateOf(repo, "done")).toMatchObject({ state: "clear", clearedBy: "review-2", latest: { id: "review-1" } });
    expect(await needing(repo)).not.toContain("done");
  });

  test("without clears, the task that was told to fix stays open", async () => {
    const { repo, data, head } = await reviewing();
    await recordReview(repo, data, { ...blocking("done"), commit: head });

    const answer = await recordReview(repo, data, { ...landing("4 manifest"), commit: head });

    expect(answer).not.toHaveProperty("cleared");
    expect(await stateOf(repo, "done")).toEqual(expect.objectContaining({ state: "open" }));
    expect(await stateOf(repo, "done")).not.toHaveProperty("clearedBy");
    expect(await needing(repo)).toContain("done");
  });

  test("one review clears three, from a session of another track", async () => {
    const { repo, data, engine, head } = await reviewing();
    await landedAt(repo, "4 manifest", LANDED_AT);
    await recordReview(repo, data, { ...blocking("done"), commit: head });
    await recordReview(repo, data, { ...blocking("4 manifest", "stop"), commit: head });
    await recordReview(repo, data, { ...blocking("5 transcoder"), commit: head });

    const answer = await recordReview(repo, engine, { ...landing("T9 store", ["review-1", "review-2", "review-3"]), commit: head });

    expect(answer.cleared?.map((one) => one.task)).toEqual(["done", "4 manifest", "5 transcoder"]);
    for (const task of ["done", "4 manifest", "5 transcoder"]) expect((await stateOf(repo, task)).state).toBe("clear");
    expect(await needing(repo)).toEqual([]);
  });

  test("a later blocking review of the cleared task opens it again", async () => {
    const { repo, data, head } = await reviewing();
    await recordReview(repo, data, { ...blocking("done"), commit: head });
    await recordReview(repo, data, { ...landing("4 manifest", ["review-1"]), commit: head });

    await recordReview(repo, data, { ...blocking("done"), commit: head });

    expect(await stateOf(repo, "done")).toEqual(expect.objectContaining({ state: "open", latest: expect.objectContaining({ id: "review-3" }) }));
    expect(await needing(repo)).toContain("done");
  });
});

describe("a clears that is refused, with nothing written", () => {
  async function refusedWith(input: Omit<ReviewInput, "commit">, setUp: (r: Awaited<ReturnType<typeof reviewing>>) => Promise<void> = async () => undefined): Promise<string> {
    const fixture = await reviewing();
    await setUp(fixture);
    const before = (await readReviews(fixture.repo)).reviews.length;
    const error = await recordReview(fixture.repo, fixture.data, { ...input, commit: fixture.head }).then(() => "", (thrown: unknown) => (thrown as Error).message);
    expect((await readReviews(fixture.repo)).reviews).toHaveLength(before);
    return error;
  }

  const fixOnDone = async ({ repo, data, head }: Awaited<ReturnType<typeof reviewing>>): Promise<void> => {
    await recordReview(repo, data, { ...blocking("done"), commit: head });
    await recordReview(repo, data, { ...landing("5 transcoder"), commit: head });
  };

  test("an id no review has: the answer names the reviews that block now", async () => {
    expect(await refusedWith(landing("4 manifest", ["rev-1"]), fixOnDone)).toBe("no review has the id rev-1; the reviews that block now: review-1 (B2 'done')");
  });

  test("a review that is this one, or one not recorded yet", async () => {
    expect(await refusedWith(landing("4 manifest", ["review-3"]), fixOnDone)).toBe("review-3 is this review; clears names earlier reviews that block");
    expect(await refusedWith(landing("4 manifest", ["review-9"]), fixOnDone)).toBe("review-9 is not recorded yet; clears names earlier reviews that block");
  });

  test("a review that does not block: there is nothing to clear", async () => {
    expect(await refusedWith(landing("4 manifest", ["review-2"]), fixOnDone)).toBe("review-2 does not block (its verdict is land), so there is nothing to clear");
  });

  test("a review that is not its task's newest: the answer names the newest", async () => {
    const twice = async (r: Awaited<ReturnType<typeof reviewing>>): Promise<void> => {
      await recordReview(r.repo, r.data, { ...blocking("done"), commit: r.head });
      await recordReview(r.repo, r.data, { ...blocking("done"), commit: r.head });
    };

    expect(await refusedWith(landing("4 manifest", ["review-1"]), twice)).toBe("review-1 is not the newest review of B2 'done'; its newest is review-2");
  });

  test("clears with another verdict: only land clears", async () => {
    expect(await refusedWith({ ...blocking("4 manifest"), clears: ["review-1"] }, fixOnDone)).toBe("only a land review clears another task's findings; this one is fix");
  });

  test("more than ten", async () => {
    const eleven = Array.from({ length: 11 }, (_, n) => `review-${n + 1}`);

    expect(await refusedWith(landing("4 manifest", eleven), fixOnDone)).toBe("clears names at most 10 reviews; this one names 11");
  });

  test("a review of a closed cycle: its task is archived", async () => {
    const archived = async ({ repo }: Awaited<ReturnType<typeof reviewing>>): Promise<void> => {
      const review = { id: "review-1", milestone: "A1", task: "1 read", track: "data", commit: "abc1234", reviewer: "a reader", verdict: "fix", blocking: 1, summary: "s", by: { track: "data", agent: "claude" }, at: LANDED_AT };
      await mkdir(cycleDir(repo.recordsDir, 1), { recursive: true });
      await writeFile(join(cycleDir(repo.recordsDir, 1), "reviews.json"), JSON.stringify({ schema: 1, nextId: 2, reviews: [review] }));
      await writeFile(cyclesPath(repo.recordsDir), JSON.stringify({ schema: 1, current: 2, cycles: [{ n: 1, from: "abc1234", to: "def5678", closedAt: LANDED_AT, closedBy: { track: "main", agent: "operator" }, said: "close it", summary: "one" }] }));
      await writeFile(reviewsPath(repo), JSON.stringify({ schema: 1, nextId: 2, reviews: [] }));
    };

    expect(await refusedWith(landing("4 manifest", ["review-1"]), archived)).toBe("review-1 is in closed cycle 1, where its task is archived; clears names reviews of the current cycle");
  });

  test("follows that names another task's review says to give it in clears", async () => {
    const error = await refusedWith({ ...landing("4 manifest"), follows: "review-1" }, fixOnDone);

    expect(error).toBe("review-1 is a review of B2 'done', not of B2 '4 manifest' (its reviews: none yet); to close another task's findings, give it in clears on a land review");
  });
});
