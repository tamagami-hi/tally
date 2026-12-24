import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { describe, expect, test } from "vitest";
import type { LineTiming } from "../../src/land/line-shell.ts";
import { hall, holderOfPlace, lineProc, signalGroup, ticketOf, ticketsIn, type LineProc } from "../support/line-proc.ts";
import { isThere, until } from "../support/running.ts";

const LIMIT_MS = 120_000;
const MS = 1000;
const CHAIN: LineTiming = { beatSeconds: 2, quietSeconds: 8, pollSeconds: 1 };
const ROUNDS_TO_JUDGE = 6;

async function roundsPast(proc: LineProc, more: number): Promise<void> {
  const from = await proc.rounds();
  await until(async () => (await proc.rounds()) >= from + more || (await isThere(proc.took)), `${proc.name} to run ${more} rounds or take the place`);
}

const beatOf = async (dir: string, ticket: string): Promise<number> => Number((await readFile(join(dir, "tickets", ticket, "beat"), "utf8").catch(() => "0 x")).split(" ")[0]);

describe("the build line after a machine sleeps twice", () => {
  test("two pauses a second apart, holder and waiter stopped together, the second short: the waiter takes no live holder's place", async () => {
    for (const waiterFirst of [true, false]) {
      const at = await hall(CHAIN);
      const holder = lineProc(at, "holder");
      await until(() => isThere(holder.took), "the holder to take the place");
      const waiter = lineProc(at, "waiter");
      await roundsPast(waiter, ROUNDS_TO_JUDGE);
      const held = (await ticketOf(at, "holder")) ?? "";
      const order = waiterFirst ? [waiter, holder] : [holder, waiter];

      for (const pausedMs of [(CHAIN.quietSeconds + 2) * MS, 3 * MS]) {
        for (const proc of order) signalGroup(proc, "SIGSTOP");
        await delay(pausedMs);
        for (const proc of order) signalGroup(proc, "SIGCONT");
        await delay(MS);
      }
      const continued = Math.floor(Date.now() / MS);
      await until(async () => (await beatOf(at.dir, held)) >= continued || !(await ticketsIn(at)).includes(held), "the holder's beater to write again, or its ticket to have been taken away");
      await roundsPast(waiter, ROUNDS_TO_JUDGE);

      expect([await isThere(waiter.took), await holderOfPlace(at), (await ticketsIn(at)).includes(held)]).toEqual([false, held, true]);
      signalGroup(holder, "SIGKILL");
      signalGroup(waiter, "SIGKILL");
    }
  }, LIMIT_MS);
});
