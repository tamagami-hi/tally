import { chmod, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, test } from "vitest";
import { Records, type Repo } from "@tally/core";
import { Watcher } from "../src/watcher.ts";
import { helped, isThere, type Helped } from "../../core/tests/support/helped.ts";
import { HAS_NO_MKFIFO, IS_ROOT, pipe } from "../../core/tests/support/special.ts";

const TWO_HOURS_AGO = new Date(Date.now() - 2 * 60 * 60 * 1000);
const TICK_MS = 100;
const PATIENCE_MS = 15_000;
const TEST_LIMIT_MS = 30_000;
const DISK = { freeSpace: async (): Promise<number> => 1024 ** 4 };
const toRestore: string[] = [];

afterEach(async () => {
  for (const folder of toRestore.splice(0)) await chmod(folder, 0o755).catch(() => undefined);
});

async function put(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
}

async function landedAndIdle(): Promise<Helped> {
  const made = await helped({}, TWO_HOURS_AGO);
  await new Records(made.repo).update((ledger) => ({ ledger: { ...ledger, milestones: ledger.milestones.map((milestone) => ({ ...milestone, tasks: [...milestone.tasks, { id: "helper work", track: "helper", status: "landed" as const, commit: "abc1234", also: [] }] })) }, message: "planned" }));
  await put(join(made.tree, ".temp", "helper", "notes.md"), "mine\n");
  return made;
}

const withTmpdir = (repo: Repo): Repo => ({ ...repo, config: { ...repo.config, commands: { ...repo.config.commands, tmpdir: ".temp/{track}/tmp" } } });

async function watchedUntilClosed(made: Helped, disk = DISK): Promise<string[]> {
  const lines: string[] = [];
  const watcher = new Watcher(async () => withTmpdir(await made.fresh()), { intervalMs: TICK_MS, log: (line) => lines.push(line), disk });
  watcher.start();
  const deadline = Date.now() + PATIENCE_MS;
  while ((await isThere(made.tree)) && lines.length === 0 && Date.now() < deadline) await delay(TICK_MS);
  await delay(3 * TICK_MS);
  await watcher.stop();
  return lines;
}

const keptIn = async (made: Helped): Promise<string[]> => (await readdir(join(made.root, ".temp", "closed", "helper"), { recursive: true })).sort();

describe("a real watcher on real timers and a landed, idle track", () => {
  test.skipIf(HAS_NO_MKFIFO)("whose scratch holds named pipes and a temporary folder closes once, keeping its notes alone (skipped where mkfifo is missing)", async () => {
    const made = await landedAndIdle();
    await put(join(made.tree, ".temp", "helper", "deep", "a", "data.txt"), "kept\n");
    await pipe(join(made.tree, ".temp", "helper", "deep", "a", "pipe"));
    await put(join(made.tree, ".temp", "helper", "tmp", "run-1", "scratch.txt"), "x".repeat(4096));
    await pipe(join(made.tree, ".temp", "helper", "tmp", "run-1", "pipe"));

    const lines = await watchedUntilClosed(made);

    expect(await isThere(made.tree)).toBe(false);
    expect(await readdir(join(made.root, ".temp", "closed"))).toEqual(["helper"]);
    expect(await keptIn(made)).toEqual(["deep", "deep/a", "deep/a/data.txt", "notes.md"]);
    expect(lines).toEqual([]);
  }, TEST_LIMIT_MS);

  test.skipIf(IS_ROOT)("whose notes hold a read-only folder closes, keeping every note (skipped as root)", async () => {
    const made = await landedAndIdle();
    const held = join(made.tree, ".temp", "helper", "zcache", "ro");
    await put(join(held, "f"), "x\n");
    await chmod(held, 0o555);
    toRestore.push(held);
    await put(join(made.tree, ".temp", "helper", "plan.md"), "important\n");

    await watchedUntilClosed(made);

    expect(await isThere(made.tree)).toBe(false);
    expect(await readFile(join(made.root, ".temp", "closed", "helper", "plan.md"), "utf8")).toBe("important\n");
    expect(await keptIn(made)).toEqual(["notes.md", "plan.md", "zcache", "zcache/ro", "zcache/ro/f"]);
  }, TEST_LIMIT_MS);

  test("is not closed when the disk options it is given put the copy under the floor, and the refusal reaches the output once", async () => {
    const made = await landedAndIdle();

    const lines = await watchedUntilClosed(made, { freeSpace: async (): Promise<number> => 0 });

    expect(await isThere(made.tree)).toBe(true);
    expect(lines).toEqual([expect.stringMatching(/^tally: a problem in .*: helper: the idle close failed 1 time, at .*: keeping the notes of track helper would copy 1 MB where 0 MB are free/)]);
  }, TEST_LIMIT_MS);
});
