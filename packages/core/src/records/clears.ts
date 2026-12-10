import { readCycles, cycleDir } from "../cycles/file.ts";
import { TallyError, namedList } from "../errors.ts";
import type { Review, ReviewVerdict } from "../schema/reviews.ts";
import { tolerated } from "../store/json.ts";
import { mayWrite, type Session } from "../state/sessions.ts";
import type { Repo } from "../store/records.ts";
import { readReviews } from "./reviews.ts";

export const MOST_CLEARS = 10;

const BLOCKS: readonly ReviewVerdict[] = ["fix", "stop"];
const REVIEW_NUMBER = /^review-([1-9]\d*)$/;

export interface Cleared {
  review: string;
  milestone: string;
  task: string;
}

export const blocks = (review: Pick<Review, "verdict">): boolean => BLOCKS.includes(review.verdict);

const taskName = (review: Pick<Review, "milestone" | "task">): string => `${review.milestone} '${review.task}'`;

export function newestOf(reviews: readonly Review[], review: Pick<Review, "milestone" | "task">): Review | undefined {
  return reviews.filter((one) => one.milestone === review.milestone && one.task === review.task).at(-1);
}

export function assertClearsFit(verdict: ReviewVerdict, clears: readonly string[]): void {
  if (clears.length === 0) return;
  if (verdict !== "land") throw new TallyError(`only a land review clears another task's findings; this one is ${verdict}`);
  if (clears.length > MOST_CLEARS) throw new TallyError(`clears names at most ${MOST_CLEARS} reviews; this one names ${clears.length}`);
}

function blockingNow(reviews: readonly Review[]): string {
  const open = reviews.filter((one) => blocks(one) && newestOf(reviews, one) === one && one.clearedBy === undefined);
  return open.length === 0 ? "none" : namedList(open.map((one) => `${one.id} (${taskName(one)})`));
}

async function archivedIn(repo: Repo, id: string): Promise<number | undefined> {
  const cycles = await tolerated(readCycles(repo.recordsDir), { schema: 1, current: 1, cycles: [] });
  for (const { n } of cycles.value.cycles) {
    const read = await tolerated(readReviews({ ...repo, recordsDir: cycleDir(repo.recordsDir, n) }), { schema: 1, nextId: 1, reviews: [] });
    if (read.value.reviews.some((one) => one.id === id)) return n;
  }
  return undefined;
}

async function unknownReview(repo: Repo, reviews: readonly Review[], nextId: number, id: string): Promise<TallyError> {
  const number = Number(REVIEW_NUMBER.exec(id)?.[1] ?? 0);
  if (number === nextId) return new TallyError(`${id} is this review; clears names earlier reviews that block`);
  if (number > nextId) return new TallyError(`${id} is not recorded yet; clears names earlier reviews that block`);
  const cycle = await archivedIn(repo, id);
  if (cycle !== undefined) return new TallyError(`${id} is in closed cycle ${cycle}, where its task is archived; clears names reviews of the current cycle`);
  return new TallyError(`no review has the id ${id}; the reviews that block now: ${blockingNow(reviews)}`);
}

export async function clearedBy(repo: Repo, session: Pick<Session, "track">, reviews: readonly Review[], nextId: number, clears: readonly string[]): Promise<Cleared[]> {
  const cleared: Cleared[] = [];
  for (const id of clears) {
    const review = reviews.find((one) => one.id === id);
    if (review === undefined) throw await unknownReview(repo, reviews, nextId, id);
    if (!blocks(review)) throw new TallyError(`${id} does not block (its verdict is ${review.verdict}), so there is nothing to clear`);
    if (review.clearedBy !== undefined) throw new TallyError(`${id} is already cleared by ${review.clearedBy}`);
    const newest = newestOf(reviews, review);
    if (newest !== review) throw new TallyError(`${id} is not the newest review of ${taskName(review)}; its newest is ${newest?.id ?? id}`);
    if (!mayWrite(repo, session, review.track)) throw new TallyError(`${id} is a review of ${taskName(review)} on track ${review.track}, so only an operator session, a session of ${review.track} or of its parent track clears it`);
    cleared.push({ review: id, milestone: review.milestone, task: review.task });
  }
  return cleared;
}

export function withClearedBy(reviews: readonly Review[], cleared: readonly Cleared[], by: string): Review[] {
  const ids = new Set(cleared.map((one) => one.review));
  return reviews.map((review) => (ids.has(review.id) ? { ...review, clearedBy: by } : review));
}
