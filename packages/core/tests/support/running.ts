import { spawn } from "node:child_process";
import { readFile, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { Line } from "../../src/schema/lines.ts";
import { RESULTS, RUNNER, writeRunner } from "../../src/land/runner.ts";
import { lineFolder } from "../../src/land/line-shell.ts";
import type { Repo } from "../../src/store/records.ts";
import { FAST } from "./line-sh.ts";
import { ownGroup } from "./groups.ts";
import { makeTracked, type Tracked } from "./tracked.ts";

export interface LiveRun {
  pid: number;
  err: () => string;
  done: Promise<{ code: number | null; signal: NodeJS.Signals | null; out: string; err: string }>;
}

export interface Lined extends Tracked {
  tree: string;
  other: string;
}

export const BUILD: Line = { name: "build", places: 1, kinds: ["green", "build"] };

export const LANDING_BUILD: Line = { ...BUILD, kinds: [...BUILD.kinds, "landing"] };

export function withLines(repo: Repo, lines: readonly Line[] | undefined): Repo {
  const { commands } = repo.config;
  return { ...repo, config: { ...repo.config, commands: { ...commands, ...(lines === undefined ? {} : { lines: [...lines] }) } } };
}

export async function lined(lines?: readonly Line[], env: Record<string, string> = {}): Promise<Lined> {
  const tracked = await makeTracked();
  const configured = { ...tracked.repo, config: { ...tracked.repo.config, commands: { ...tracked.repo.config.commands, env: { ...tracked.repo.config.commands.env, ...env } } } };
  const repo = withLines(configured, lines);
  const tree = tracked.trees["data"] ?? "";
  const other = tracked.trees["engine"] ?? "";
  await writeRunner(repo, tree, "data", { timing: FAST });
  await writeRunner(repo, other, "engine", { timing: FAST });
  return { ...tracked, repo, tree, other };
}

export function startRun(tree: string, args: readonly string[]): LiveRun {
  let out = "";
  let err = "";
  const child = spawn("sh", [join(tree, RUNNER), ...args], { cwd: tree, detached: true });
  ownGroup(child.pid);
  child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString()));
  child.stderr.on("data", (chunk: Buffer) => (err += chunk.toString()));
  return {
    pid: child.pid ?? 0,
    err: () => err,
    done: new Promise((finished) => child.on("close", (code, signal) => finished({ code, signal, out, err }))),
  };
}

const PATIENCE_MS = 20_000;

export async function until(seen: () => boolean | Promise<boolean>, what: string): Promise<void> {
  const deadline = Date.now() + PATIENCE_MS;
  while (!(await seen())) {
    if (Date.now() > deadline) throw new Error(`waited ${PATIENCE_MS} ms for ${what}`);
    await delay(50);
  }
}

export const isThere = (path: string): Promise<boolean> => stat(path).then(() => true, () => false);

export const BOUND_SECONDS = 60;

export const boundedWait = (release: string, every: string): string => `at=$(date +%s); while [ ! -e '${release}' ]; do [ -d '${dirname(release)}' ] || exit 0; [ $(( $(date +%s) - at )) -lt ${BOUND_SECONDS} ] || exit 0; sleep ${every}; done`;

export const holding = (marker: string, release: string): string[] => ["sh", "-c", `: > '${marker}'; ${boundedWait(release, "0.05")}`];

export async function release(path: string): Promise<void> {
  await writeFile(path, "");
}

export async function results(tree: string): Promise<Record<string, string>[]> {
  const folder = join(tree, RESULTS);
  const ids = (await readdir(folder).catch(() => [])).filter((name) => !name.endsWith(".tmp")).sort();
  return Promise.all(ids.map(async (id) => {
    const fields: Record<string, string> = { id };
    for (const name of await readdir(join(folder, id))) fields[name] = await readFile(join(folder, id, name), "utf8");
    return fields;
  }));
}

export const lineTickets = async (root: string, name = "build"): Promise<string[]> => (await readdir(join(lineFolder(root, name), "tickets")).catch(() => [])).sort();

export const linePlaces = async (root: string, name = "build"): Promise<string[]> => (await readdir(join(lineFolder(root, name), "places")).catch(() => [])).sort();
