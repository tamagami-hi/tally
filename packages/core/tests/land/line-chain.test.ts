import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { describe, expect, test } from "vitest";
import type { LineTiming } from "../../src/land/line-shell.ts";
import { hall, holderOfPlace, lineProc, membersOf, saidBy, signalGroup, ticketOf, ticketsIn, type LineProc, type Member } from "../support/line-proc.ts";
import { isThere, until } from "../support/running.ts";

const LIMIT_MS = 120_000;
const MS = 1000;
const CHAIN: LineTiming = { beatSeconds: 2, quietSeconds: 8, pollSeconds: 1, lateSeconds: 4 };
const ROUNDS_TO_JUDGE = 6;

async function roundsPast(proc: LineProc, more: number): Promise<void> {
  const from = await proc.rounds();
  await until(async () => (await proc.rounds()) >= from + more || (await isThere(proc.took)), `${proc.name} to run ${more} rounds or take the place`);
}

const beaterOf = (holder: LineProc): Member[] => {
  const members = membersOf(holder.pid);
  const beater = members.find((one) => one.ppid === holder.pid && one.args.startsWith("sh "));
  return beater === undefined ? [] : [beater, ...members.filter((one) => one.ppid === beater.pid)];
};

const signalEach = (pids: readonly number[], signal: NodeJS.Signals): void => {
  for (const pid of pids) {
    try {
      process.kill(pid, signal);
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
    }
  }
};

const beatOf = async (dir: string, ticket: string): Promise<number> => Number((await readFile(join(dir, "tickets", ticket, "beat"), "utf8").catch(() => "0 x")).split(" ")[0]);

describe("the build line after a machine sleeps twice", () => {
  test("a second, short pause inside the waiter's settling does not let it take a live holder's place before its beater has run", async () => {
    const at = await hall(CHAIN);
    const holder = lineProc(at, "holder");
    await until(() => isThere(holder.took), "the holder to take the place");
    const waiter = lineProc(at, "waiter");
    await roundsPast(waiter, ROUNDS_TO_JUDGE);
    const held = (await ticketOf(at, "holder")) ?? "";

    signalGroup(holder, "SIGSTOP");
    signalGroup(waiter, "SIGSTOP");
    await delay(100);
    const beater = beaterOf(holder).map((one) => one.pid);
    const rest = () => membersOf(holder.pid).map((one) => one.pid).filter((pid) => !beater.includes(pid));
    await delay((CHAIN.quietSeconds + 2) * MS);
    signalEach(rest(), "SIGCONT");
    signalGroup(waiter, "SIGCONT");
    await delay(MS);
    signalGroup(waiter, "SIGSTOP");
    signalEach(rest(), "SIGSTOP");
    await delay(3 * MS);
    signalEach(rest(), "SIGCONT");
    signalGroup(waiter, "SIGCONT");
    await delay(MS);
    const tookBeforeTheBeat = await isThere(waiter.took);
    const released = Math.floor(Date.now() / MS);
    signalEach(beater, "SIGCONT");
    await until(async () => (await beatOf(at.dir, held)) >= released || !(await ticketsIn(at)).includes(held), "the holder's beater to write again, or its ticket to have been taken away");
    await roundsPast(waiter, ROUNDS_TO_JUDGE);

    expect([tookBeforeTheBeat, await isThere(waiter.took), await holderOfPlace(at), (await ticketsIn(at)).includes(held)]).toEqual([false, false, held, true]);
  }, LIMIT_MS);

  test("a waiter kept from judging a quiet-looking place past the quiet limit, since its own rounds keep starting late, says so once", async () => {
    const timing: LineTiming = { beatSeconds: 1, quietSeconds: 3, pollSeconds: 1, lateSeconds: 1 };
    const at = await hall(timing);
    const holder = lineProc(at, "holder");
    await until(() => isThere(holder.took), "the holder to take the place");
    signalGroup(holder, "SIGKILL");
    const waiter = lineProc(at, "waiter");
    await until(async () => (await ticketOf(at, "waiter")) !== undefined, "the waiter to join");

    const until12 = Date.now() + 12 * MS;
    while (Date.now() < until12 && !(await isThere(waiter.took))) {
      signalGroup(waiter, "SIGSTOP");
      await delay(2.5 * MS);
      signalGroup(waiter, "SIGCONT");
      await delay(0.3 * MS);
    }
    const said = await saidBy(at, "waiter");

    expect(said.split("\n").filter((line) => line.includes("does not judge it"))).toEqual(["tally: waiting for the build line, position 1; place 1 looks quiet, and this run does not judge it, since its own rounds keep starting late"]);
    expect(await isThere(waiter.took)).toBe(false);
  }, LIMIT_MS);
});
