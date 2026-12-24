import { spawn } from "node:child_process";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { describe, expect, test } from "vitest";
import { ticketFiles, waitScript, type TicketFiles } from "../../src/land/wait-script.ts";
import { tmpDir } from "../support/tmp.ts";

interface Ran {
  code: number;
  out: string;
  err: string;
}

interface Live {
  out: () => string;
  done: Promise<Ran>;
}

function started(path: string): Live {
  let out = "";
  let err = "";
  const child = spawn("sh", [path]);
  child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString()));
  child.stderr.on("data", (chunk: Buffer) => (err += chunk.toString()));
  return { out: () => out, done: new Promise((finished) => child.on("close", (code) => finished({ code: code ?? -1, out, err }))) };
}

const running = (path: string): Promise<Ran> => started(path).done;

const PATIENCE_MS = 15_000;

async function until(seen: () => boolean | Promise<boolean>): Promise<void> {
  const deadline = Date.now() + PATIENCE_MS;
  while (!(await seen()) && Date.now() < deadline) await delay(50);
}

async function asTheServiceWrites(path: string, text: string): Promise<void> {
  await writeFile(`${path}.tmp`, text);
  await rename(`${path}.tmp`, path);
}

const holds = (path: string, text: string): Promise<boolean> => readFile(path, "utf8").then((held) => held === text, () => false);

async function scripted(limitSeconds?: number): Promise<{ folder: string; files: TicketFiles }> {
  const folder = await tmpDir("tally-wait-");
  const files = ticketFiles(folder, "t1");
  await mkdir(join(folder, ".temp", "tally", "landing"), { recursive: true });
  await writeFile(files.script, waitScript({ ticket: "t1", files, ...(limitSeconds === undefined ? {} : { limitSeconds }) }));
  return { folder, files };
}

const beating = (files: TicketFiles): (() => void) => {
  const timer = setInterval(() => void writeFile(files.alive, new Date().toISOString()), 200);
  return () => clearInterval(timer);
};

describe("the waiting script", () => {
  test.each([
    ["0", "tally: landed at abc1234: 1 commit", 0],
    ["1", "tally: the landing failed: abc1234 failed its checks (exit 5); the log is /x/land.log", 1],
    ["2", "tally: the landing was cancelled", 2],
  ])("ends with the code and the words of the end the service wrote (%s)", async (code, words, exit) => {
    const { files } = await scripted();
    await writeFile(files.end, `${code}\n${words}\n`);

    const ran = await running(files.script);

    expect(ran.code).toBe(exit);
    expect(ran.out).toBe(`${words}\n`);
  });

  test("prints each new state line once, runs the turn's script once, and takes its end from the service, not from that script", async () => {
    const { folder, files } = await scripted();
    const turn = join(folder, "turn-1.sh");
    const seen = join(folder, "seen.txt");
    await writeFile(turn, `echo checks >> ${seen}\necho the turn ran\nexit 7\n`);
    await asTheServiceWrites(files.state, "queued\n-\ntally: t1 waits behind 1: api (claude) at its turn\n");
    const stop = beating(files);
    const waiting = started(files.script);
    await until(() => waiting.out().includes("waits behind 1"));
    await asTheServiceWrites(files.state, `turn\n${turn}\ntally: t1 has its turn; its checks run now\n`);
    await until(() => waiting.out().includes("the turn ran"));
    await asTheServiceWrites(files.end, "0\ntally: landed at abc1234: 1 commit\n");

    const ran = await waiting.done;
    stop();

    expect(ran.code).toBe(0);
    expect(ran.out).toBe("tally: t1 waits behind 1: api (claude) at its turn\ntally: t1 has its turn; its checks run now\nthe turn ran\ntally: landed at abc1234: 1 commit\n");
    expect(await readFile(seen, "utf8")).toBe("checks\n");
  }, 20_000);

  test("runs a turn prepared again, whose script is another", async () => {
    const { folder, files } = await scripted();
    const seen = join(folder, "seen.txt");
    const first = join(folder, "turn-1.sh");
    const second = join(folder, "turn-2.sh");
    await writeFile(first, `echo one >> ${seen}\n`);
    await writeFile(second, `echo two >> ${seen}\n`);
    await asTheServiceWrites(files.state, `turn\n${first}\ntally: t1 has its turn\n`);
    const stop = beating(files);
    const waiting = started(files.script);
    await until(() => holds(seen, "one\n"));
    await asTheServiceWrites(files.state, `turn\n${second}\ntally: t1 has its turn again: main moved\n`);
    await until(() => holds(seen, "one\ntwo\n"));
    await asTheServiceWrites(files.end, "0\ntally: landed at abc1234: 1 commit\n");

    expect((await waiting.done).code).toBe(0);
    stop();
    expect(await readFile(seen, "utf8")).toBe("one\ntwo\n");
  }, 20_000);

  test("stops when the service has not beaten for its limit, saying to call land_wait, and exits 3", async () => {
    const { files } = await scripted(2);
    await writeFile(files.state, "queued\n-\ntally: t1 waits behind 1\n");

    const ran = await running(files.script);

    expect(ran.code).toBe(3);
    expect(ran.err).toBe("tally: the service has not moved ticket t1 for 2 seconds, so this script stops waiting; call land_wait with ticket t1 to see where it stands\n");
  }, 20_000);

  test("waits five minutes for a beat by default, and says so in its sentence", () => {
    const files = ticketFiles("/w", "t1");

    expect(waitScript({ ticket: "t1", files })).toContain("limit=300\n");
    expect(waitScript({ ticket: "t1", files })).toContain("for 5 minutes, so this script stops waiting; call land_wait with ticket t1");
    expect(files).toEqual({ script: "/w/.temp/tally/landing/t1.wait.sh", state: "/w/.temp/tally/landing/t1.state", alive: "/w/.temp/tally/landing/t1.alive", end: "/w/.temp/tally/landing/t1.end" });
  });
});
