import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { describe, expect, test } from "vitest";
import type { LineTiming } from "../../src/land/line-shell.ts";
import { hall, holderOfPlace, jump, lineProc, signalGroup, ticketOf, ticketsIn, type Hall, type LineProc } from "../support/line-proc.ts";
import { isThere, until } from "../support/running.ts";

const LIMIT_MS = 120_000;
const CLOCK: LineTiming = { beatSeconds: 4, quietSeconds: 11, pollSeconds: 1 };
const STEADY = 6;
const JUMP = 5;

async function roundsPast(proc: LineProc, more: number): Promise<number> {
  const from = await proc.rounds();
  await until(async () => (await proc.rounds()) >= from + more || (await isThere(proc.took)), `${proc.name} to run ${more} rounds or take the place`);
  return proc.rounds();
}

const beatOf = async (at: Hall, ticket: string): Promise<string> => (await readFile(join(at.dir, "tickets", ticket, "beat"), "utf8").catch(() => "")).trim();

async function beatChanges(at: Hall, ticket: string, times: number): Promise<void> {
  for (let seen = 0; seen < times; seen += 1) {
    const before = await beatOf(at, ticket);
    await until(async () => (await beatOf(at, ticket)) !== before || !(await ticketsIn(at)).includes(ticket), "the holder's beat to change");
  }
}

async function holding(at: Hall): Promise<{ holder: LineProc; held: string }> {
  const holder = lineProc(at, "holder");
  await until(() => isThere(holder.took), "the holder to take the place");
  return { holder, held: (await ticketOf(at, "holder")) ?? "" };
}

async function tookWithin(proc: LineProc, ms: number): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await isThere(proc.took)) return true;
    await delay(100);
  }
  return isThere(proc.took);
}

const sparedHolder = async (at: Hall, waiter: LineProc, held: string): Promise<boolean[]> => [await isThere(waiter.took), (await holderOfPlace(at)) === held, (await ticketsIn(at)).includes(held)];

describe("the build line against a wall clock that jumps", () => {
  test("the reader's sequence: three jumps just under the old late limit in three sleeps running and one at a round's start take no live holder's place", async () => {
    const at = await hall(CLOCK, { clock: true });
    const { held } = await holding(at);
    const waiter = lineProc(at, "waiter");
    await roundsPast(waiter, STEADY + 2);
    await beatChanges(at, held, 1);

    for (let sleeps = 0; sleeps < 3; sleeps += 1) {
      await roundsPast(waiter, 1);
      await delay(200);
      await jump(at, JUMP);
    }
    await roundsPast(waiter, 1);
    await jump(at, JUMP);
    await roundsPast(waiter, STEADY + 4);
    await beatChanges(at, held, 1);

    expect(await sparedHolder(at, waiter, held)).toEqual([false, true, true]);
  }, LIMIT_MS);

  test("one jump of ten times the quiet limit while the holder beats takes nothing in the rounds after it", async () => {
    const at = await hall(CLOCK, { clock: true });
    const { held } = await holding(at);
    const waiter = lineProc(at, "waiter");
    await roundsPast(waiter, STEADY + 2);
    await beatChanges(at, held, 1);

    await jump(at, 10 * CLOCK.quietSeconds);
    await roundsPast(waiter, STEADY + 2);
    await beatChanges(at, held, 2);

    expect(await sparedHolder(at, waiter, held)).toEqual([false, true, true]);
  }, LIMIT_MS);

  test("a dead holder, its clock jumping, is still freed once enough rounds have seen its beat stay the same", async () => {
    const at = await hall(CLOCK, { clock: true });
    const { holder } = await holding(at);
    const waiter = lineProc(at, "waiter");
    await roundsPast(waiter, 2);

    signalGroup(holder, "SIGKILL");
    for (let sleeps = 0; sleeps < 3; sleeps += 1) {
      await roundsPast(waiter, 1);
      await jump(at, JUMP);
    }
    await until(() => isThere(waiter.took), "the waiter to take the dead holder's place");

    expect(await holderOfPlace(at)).toBe(await ticketOf(at, "waiter"));
  }, LIMIT_MS);

  test("a clock stepped back ten times the quiet limit costs a round, not the step: a holder that dies after it is freed once its last beat is past the quiet limit", async () => {
    const at = await hall(CLOCK, { clock: true });
    const { holder, held } = await holding(at);
    const waiter = lineProc(at, "waiter");
    await roundsPast(waiter, 2);

    await jump(at, -10 * CLOCK.quietSeconds);
    await beatChanges(at, held, 1);
    signalGroup(holder, "SIGKILL");

    expect(await tookWithin(waiter, 3 * CLOCK.quietSeconds * 1000)).toBe(true);
    expect(await holderOfPlace(at)).toBe(await ticketOf(at, "waiter"));
  }, LIMIT_MS);

  test("a waiter that joins beside a beat already old and dead takes the place after its rounds have seen it, not before", async () => {
    const at = await hall(CLOCK, { clock: true });
    const { holder } = await holding(at);
    signalGroup(holder, "SIGKILL");
    await jump(at, 2 * CLOCK.quietSeconds);

    const waiter = lineProc(at, "waiter");
    await until(() => isThere(waiter.took), "the waiter to take the dead holder's place");

    expect(await waiter.rounds()).toBeGreaterThanOrEqual(STEADY);
  }, LIMIT_MS);

  test("a waiter that joins beside a beat old by the clock but alive never takes the place", async () => {
    const at = await hall(CLOCK, { clock: true });
    const { held } = await holding(at);
    await jump(at, 10 * CLOCK.quietSeconds);

    const waiter = lineProc(at, "waiter");
    await roundsPast(waiter, STEADY + 2);
    await beatChanges(at, held, 2);

    expect(await sparedHolder(at, waiter, held)).toEqual([false, true, true]);
  }, LIMIT_MS);

  test("a waiter whose sleep returns at once, its clock jumping a poll each round outside its measured sleep, counts no round, so it takes no live holder's place", async () => {
    const timing = { ...CLOCK, pollSeconds: 2 };
    const at = await hall(timing, { clock: true });
    const { held } = await holding(at);
    const waiter = lineProc(at, "waiter", { noSleep: true, sayJumps: timing.pollSeconds });
    await until(async () => (await ticketOf(at, "waiter")) !== undefined, "the waiter to join");

    await beatChanges(at, held, 2);

    expect(await sparedHolder(at, waiter, held)).toEqual([false, true, true]);
    await writeFile(join(at.root, "waiter.go"), "");
  }, LIMIT_MS);
});
