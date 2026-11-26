import type { Failed } from "../state/rest.ts";

const RETRY_MINUTES: readonly number[] = [5, 10, 20, 40, 60];
const MS_PER_MINUTE = 60_000;

export const MOST_IDLE_CLOSE_TRIES = RETRY_MINUTES.length + 1;

const STOPPED = "tally will not try again by itself";
const CLOSES_IT = "track_close closes it once the cause is gone";

export function nextTryAt(failed: Failed): Date | undefined {
  const wait = RETRY_MINUTES[failed.tries - 1];
  return wait === undefined ? undefined : new Date(Date.parse(failed.lastAt) + wait * MS_PER_MINUTE);
}

export function isDue(failed: Failed | undefined, now: Date): boolean {
  if (failed === undefined) return true;
  const next = nextTryAt(failed);
  return next !== undefined && now.getTime() >= next.getTime();
}

const times = (count: number): string => `${count} ${count === 1 ? "time" : "times"}`;

function whatNext(failed: Failed): string {
  const next = nextTryAt(failed);
  return next === undefined ? `${STOPPED}; ${CLOSES_IT}` : `tally tries again at ${next.toISOString()}`;
}

export function failedProblem(name: string, failed: Failed): string {
  const first = `${failed.tries === 1 ? "at" : "first at"} ${failed.firstAt}: ${failed.firstError}`;
  const latest = failed.lastError === failed.firstError ? "" : `; the latest, at ${failed.lastAt}: ${failed.lastError}`;
  return `${name}: the idle close failed ${times(failed.tries)}, ${first}${latest}; ${whatNext(failed)}`;
}

export function failedNote(name: string, failed: Failed): string | undefined {
  if (failed.tries === 1) return `track ${name} is landed and idle, but tally could not close it: ${failed.firstError}; ${whatNext(failed)}`;
  if (failed.tries === MOST_IDLE_CLOSE_TRIES) return `track ${name} could not be closed after ${failed.tries} tries (the latest: ${failed.lastError}); ${STOPPED}: once the cause is gone, track_close closes it`;
  return undefined;
}
