import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, test } from "vitest";
import { LINE_TIMING, lineFunctions } from "../../src/land/line-shell.ts";
import { SLEEPY, hall, holderOfPlace, lineProc, signalGroup, ticketOf, ticketsIn, type LineProc } from "../support/line-proc.ts";
import { isThere, until } from "../support/running.ts";

const LIMIT_MS = 150_000;
const MS = 1000;
const PAUSED_MS = (SLEEPY.quietSeconds + 1.5) * MS;
const ROUNDS_TO_JUDGE = SLEEPY.holdOffSeconds + 2 * SLEEPY.pollSeconds + 1;

const started: LineProc[] = [];

afterEach(() => {
  for (const proc of started.splice(0)) {
    try {
      process.kill(-proc.pid, "SIGKILL");
    } catch {
      continue;
    }
  }
});

function begun(at: Awaited<ReturnType<typeof hall>>, name: string): LineProc {
  const proc = lineProc(at, name);
  started.push(proc);
  return proc;
}

async function roundsPast(proc: LineProc, more: number): Promise<void> {
  const from = await proc.rounds();
  await until(async () => (await proc.rounds()) >= from + more || (await isThere(proc.took)), `${proc.name} to run ${more} rounds or take the place`);
}

describe("the build line after the machine sleeps", () => {
  test("a holder and a waiter stopped together past the quiet limit and continued, in either order: the waiter waits for the holder's command", async () => {
    for (const waiterFirst of [true, false, true]) {
      const at = await hall();
      const holder = begun(at, "holder");
      await until(() => isThere(holder.took), "the holder to take the place");
      const waiter = begun(at, "waiter");
      await roundsPast(waiter, 1);
      const held = await ticketOf(at, "holder");

      signalGroup(holder, "SIGSTOP");
      signalGroup(waiter, "SIGSTOP");
      await delay(PAUSED_MS);
      for (const proc of waiterFirst ? [waiter, holder] : [holder, waiter]) signalGroup(proc, "SIGCONT");
      await roundsPast(waiter, ROUNDS_TO_JUDGE);

      expect([await isThere(waiter.took), await holderOfPlace(at), (await ticketsIn(at)).includes(held ?? "")]).toEqual([false, held, true]);
      await writeFile(holder.go, "");
      await until(() => isThere(waiter.took), "the waiter to take the place once the holder ends");
      await writeFile(waiter.go, "");
      await Promise.all([holder.done, waiter.done]);
    }
  }, LIMIT_MS);

  test("a waiter that joins while a live holder's beat is older than the quiet limit does not take the place", async () => {
    const at = await hall();
    const holder = begun(at, "holder");
    await until(() => isThere(holder.took), "the holder to take the place");
    const held = await ticketOf(at, "holder");
    signalGroup(holder, "SIGSTOP");
    await writeFile(join(at.dir, "tickets", held ?? "", "beat"), `${Math.floor(Date.now() / MS) - 3 * SLEEPY.quietSeconds} ${held ?? ""}\n`);

    const waiter = begun(at, "waiter");
    await until(async () => (await ticketOf(at, "waiter")) !== undefined, "the waiter to join");
    signalGroup(holder, "SIGCONT");
    await roundsPast(waiter, ROUNDS_TO_JUDGE);

    expect([await isThere(waiter.took), await holderOfPlace(at)]).toEqual([false, held]);
    await writeFile(holder.go, "");
    await until(() => isThere(waiter.took), "the waiter to take the place once the holder ends");
    await writeFile(waiter.go, "");
  }, LIMIT_MS);

  test("a holder that is truly dead is still freed, within the quiet limit, the hold-off and two polls of its death", async () => {
    const at = await hall();
    const holder = begun(at, "holder");
    await until(() => isThere(holder.took), "the holder to take the place");
    const waiter = begun(at, "waiter");
    await roundsPast(waiter, ROUNDS_TO_JUDGE);

    signalGroup(holder, "SIGKILL");
    const died = Date.now();
    await until(() => isThere(waiter.took), "the waiter to take the dead holder's place");

    expect(Date.now() - died).toBeLessThan((SLEEPY.quietSeconds + SLEEPY.holdOffSeconds + 2 * SLEEPY.pollSeconds + 2) * MS);
    await writeFile(waiter.go, "");
  }, LIMIT_MS);

  test("a dead waiter at the head is still swept, and the next takes the place", async () => {
    const at = await hall();
    const holder = begun(at, "holder");
    await until(() => isThere(holder.took), "the holder to take the place");
    const head = begun(at, "head");
    await until(async () => (await ticketOf(at, "head")) !== undefined, "the head to join");
    const next = begun(at, "next");
    await roundsPast(next, 1);

    signalGroup(head, "SIGKILL");
    await until(async () => (await ticketOf(at, "head")) === undefined, "the dead head's ticket to be swept");
    await writeFile(holder.go, "");
    await until(() => isThere(next.took), "the next to take the place");
    await writeFile(next.go, "");
  }, LIMIT_MS);

  test("its timing keeps a late round shorter than a live beat can grow quiet in, and a hold-off long enough for every beater to have a round", () => {
    expect(() => lineFunctions({ ...LINE_TIMING, lateSeconds: 25 })).toThrow("a line's late round (25 s) must be shorter than its quiet limit less its beat (25 s)");
    expect(() => lineFunctions({ ...LINE_TIMING, holdOffSeconds: 6 })).toThrow("a line's hold-off (6 s) must be at least its beat and its poll (7 s)");
    expect(lineFunctions(LINE_TIMING).length).toBeGreaterThan(0);
  });
});

