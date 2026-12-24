import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, test } from "vitest";
import { aliveFunction } from "../../src/land/alive.ts";
import { beaterLines, stopFunctions } from "../../src/land/land-stop.ts";
import { lineFunctions } from "../../src/land/line-shell.ts";
import { SLEEPY, hall, lineProc, lineScript, ticketOf, type LineProc } from "../support/line-proc.ts";
import { isThere, until } from "../support/running.ts";

const LIMIT_MS = 90_000;
const MS = 1000;
const BOUND_MS = (SLEEPY.quietSeconds + SLEEPY.holdOffSeconds + 2 * SLEEPY.pollSeconds + 2) * MS;
const groups: number[] = [];

afterEach(() => {
  for (const pid of groups.splice(0)) {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      continue;
    }
  }
});

async function within(ms: number, seen: () => Promise<boolean>): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await seen()) return true;
    await delay(50);
  }
  return seen();
}

describe("a holder's shell killed under a parent that never reaps it", () => {
  test("stops beating once it is a zombie, and the next run takes the place within the quiet limit and the hold-off", async () => {
    const at = await hall();
    const script = join(at.root, "holder.sh");
    await writeFile(script, `${lineScript(at, "holder")}\n`);
    const parent = spawn("sh", ["-c", `sh ${script} & exec sleep 300`], { detached: true, stdio: "ignore" });
    groups.push(parent.pid ?? 0);
    await until(() => isThere(join(at.root, "holder.took")), "the holder to take the place");
    const waiter: LineProc = lineProc(at, "waiter");
    groups.push(waiter.pid);
    await until(async () => (await waiter.rounds()) > SLEEPY.holdOffSeconds + 1, "the waiter to be past its hold-off");
    const held = await ticketOf(at, "holder");
    const shell = Number((await readFile(join(at.dir, "tickets", held ?? "", "pid"), "utf8")).trim());

    process.kill(shell, "SIGKILL");
    const took = await within(BOUND_MS, () => isThere(waiter.took));

    expect(took).toBe(true);
    await writeFile(waiter.go, "");
  }, LIMIT_MS);

  test("the turn's beater asks the same function as the line's", () => {
    const shared = aliveFunction.join("\n");

    expect(stopFunctions(undefined).join("\n")).toContain(shared);
    expect(lineFunctions().join("\n")).toContain(shared);
    expect(beaterLines(5)[0]).toBe("( while tally_alive $$; do");
    expect(lineFunctions().join("\n")).toContain("( while tally_alive $$; do line_beat;");
  });
});

