import { chmod, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { listNotes } from "../../src/records/notes.ts";
import { endSession } from "../../src/state/end.ts";
import { readRest } from "../../src/state/rest.ts";
import { openSession } from "../../src/state/sessions.ts";
import { Records } from "../../src/store/records.ts";
import { closeTrack } from "../../src/tracks/close.ts";
import { closeIdleTracks } from "../../src/tracks/idle.ts";
import { helped, isThere, type Helped } from "../support/helped.ts";
import { IS_ROOT, unreadable } from "../support/special.ts";

const OPENED = new Date("2026-11-12T09:00:00.000Z");
const at = (minutes: number): Date => new Date(OPENED.getTime() + minutes * 60_000);
const PLENTY = { freeSpace: async (): Promise<number> => 1024 ** 4 };
const FIRST = 61;
const TWO_SECONDS = 2 / 60;
const RETRIES = [5, 10, 20, 40, 60];
const A_DAY = 24 * 60;

async function failing(): Promise<Helped & { locked: string }> {
  const made = await helped({}, OPENED);
  await new Records(made.repo).update((ledger) => ({ ledger: { ...ledger, milestones: ledger.milestones.map((milestone) => ({ ...milestone, tasks: [...milestone.tasks, { id: "helper work", track: "helper", status: "landed" as const, commit: "abc1234", also: [] }] })) }, message: "planned" }));
  await writeFile(join(made.tree, ".temp", "helper", "notes.md"), "mine\n");
  const locked = join(made.tree, ".temp", "helper", "deep", "locked.md");
  await unreadable(locked);
  return { ...made, locked };
}

const tick = async (made: Helped, minutes: number) => closeIdleTracks(await made.fresh(), at(minutes), PLENTY);
const tries = async (made: Helped): Promise<number | undefined> => (await readRest(made.repo, "helper")).failed?.tries;
const notes = async (made: Helped): Promise<string[]> => (await listNotes(await made.fresh(), { track: "data", state: "all" })).map((note) => note.text);
const closedHolds = async (made: Helped): Promise<string[]> => readdir(join(made.root, ".temp", "closed")).catch(() => []);

async function failSixTimes(made: Helped): Promise<number> {
  let when = FIRST;
  await tick(made, when);
  for (const wait of RETRIES) {
    when += wait;
    await tick(made, when);
  }
  return when;
}

describe.skipIf(IS_ROOT)("an idle close that fails (skipped as root, who reads every file)", () => {
  test("is not tried again on the next tick: nothing is left, the tries stand at one, and the parent is told once with the error and the next try", async () => {
    const made = await failing();

    await tick(made, FIRST);
    const second = await tick(made, FIRST + TWO_SECONDS);

    expect(await closedHolds(made)).toEqual([]);
    expect(await tries(made)).toBe(1);
    expect(await notes(made)).toEqual([expect.stringMatching(/^track helper is landed and idle, but tally could not close it: .*EACCES.*; tally tries again at 2026-11-12T10:06:00\.000Z$/)]);
    expect(second.closed).toEqual([]);
    expect(second.problems).toEqual([expect.stringMatching(/^helper: the idle close failed 1 time, at 2026-11-12T10:01:00\.000Z: .*EACCES.*; tally tries again at 2026-11-12T10:06:00\.000Z$/)]);
    expect(await isThere(made.tree)).toBe(true);
  });

  test("is tried again five minutes after the first failure, then after 10, 20, 40 and 60, and after the sixth never by itself", async () => {
    const made = await failing();
    await tick(made, FIRST);

    await tick(made, FIRST + 4);
    const before = await tries(made);
    await tick(made, FIRST + 6);
    const after = await tries(made);
    await tick(made, FIRST + 6 + 9);
    const early = await tries(made);

    expect([before, after, early]).toEqual([1, 2, 2]);
  });

  test("tells the parent twice in all, the second time that tally stops and that track_close closes it, and a day later tries nothing", async () => {
    const made = await failing();

    const last = await failSixTimes(made);
    const later = await tick(made, last + A_DAY);

    expect(await tries(made)).toBe(6);
    expect(await notes(made)).toEqual([expect.stringContaining("tally could not close it"), expect.stringMatching(/^track helper could not be closed after 6 tries \(the latest: .*EACCES.*\); tally will not try again by itself: once the cause is gone, track_close closes it$/)]);
    expect(later.problems).toEqual([expect.stringMatching(/^helper: the idle close failed 6 times, first at 2026-11-12T10:01:00\.000Z: .*; tally will not try again by itself; track_close closes it once the cause is gone$/)]);
    expect(await closedHolds(made)).toEqual([]);
  });

  test("names the latest error on the board where it differs from the first", async () => {
    const made = await failing();
    await tick(made, FIRST);
    await chmod(made.locked, 0o600);
    const refusing = { freeSpace: async (): Promise<number> => 0 };

    const second = await closeIdleTracks(await made.fresh(), at(FIRST + 5), refusing);

    expect(second.problems).toEqual([expect.stringMatching(/^helper: the idle close failed 2 times, first at 2026-11-12T10:01:00\.000Z: .*EACCES.*; the latest, at 2026-11-12T10:06:00\.000Z: keeping the notes of track helper would copy .*; tally tries again at 2026-11-12T10:16:00\.000Z$/)]);
  });

  test("is forgotten when a session on the track ends, which starts the idle time again", async () => {
    const made = await failing();
    await failSixTimes(made);

    const session = await openSession(await made.fresh(), { worktree: made.tree, agent: "sonnet" }, at(400));
    await endSession(await made.fresh(), session.id, at(410));

    expect((await readRest(made.repo, "helper")).failed).toBeUndefined();
    expect((await readRest(made.repo, "helper")).endedAt).toBe(at(410).toISOString());
  });

  test("after a session ends on the track, a pass before the idle time is over tries nothing, and a pass after it tries the close again", async () => {
    const made = await failing();
    await failSixTimes(made);
    const session = await openSession(await made.fresh(), { worktree: made.tree, agent: "sonnet" }, at(400));
    await endSession(await made.fresh(), session.id, at(410));

    await tick(made, 440);
    const early = (await readRest(made.repo, "helper")).failed;
    await tick(made, 471);

    expect(early).toBeUndefined();
    expect(await tries(made)).toBe(1);
    expect((await readRest(made.repo, "helper")).failed?.firstAt).toBe(at(471).toISOString());
  });

  test("never holds back track_close, which closes it once the cause is gone and forgets the failure", async () => {
    const made = await failing();
    await failSixTimes(made);
    await chmod(made.locked, 0o600);

    const closed = await closeTrack(await made.fresh(), made.operator, "helper", at(500), PLENTY);

    expect(closed.kept).toBe(join(made.root, ".temp", "closed", "helper"));
    expect(await readRest(made.repo, "helper")).toEqual({});
  });
});

describe("an error before the close", () => {
  test("stays a problem as before and writes no failure", async () => {
    const made = await failing();
    await writeFile(join(made.repo.recordsDir, "ledger.json"), "{ not json");

    const result = await tick(made, FIRST);

    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]).toMatch(/^helper: .*not valid JSON/);
    expect(await readRest(made.repo, "helper")).toEqual({});
  });
});
