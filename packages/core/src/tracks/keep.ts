import type { Stats } from "node:fs";
import { cp, lstat, mkdir, readdir, rm } from "node:fs/promises";
import { basename, join, relative, resolve, sep } from "node:path";
import { safeName } from "../records/handoffs.ts";
import { SCRATCH_ROOT } from "../state/scratch.ts";
import type { Repo } from "../store/records.ts";
import { isPresent } from "./file.ts";

export const CLOSED_FOLDER = "closed";

const RUNNER_FOLDER = "tally";
const MOST_NAMED_SKIPPED = 5;

export interface Skipped {
  total: number;
  paths: string[];
}

export interface Kept {
  folder?: string;
  skipped?: Skipped;
  leftOut?: string;
}

interface Found {
  path: string;
  isWorth: boolean;
  skipped: readonly string[];
}

async function listing(folder: string): Promise<string[]> {
  try {
    return await readdir(folder);
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

const isCopied = (info: Stats): boolean => info.isFile() || info.isDirectory() || info.isSymbolicLink();

const isWithin = (path: string, folder: string | undefined): boolean => folder !== undefined && (path === folder || path.startsWith(`${folder}${sep}`));

async function found(path: string, leftOut: string | undefined): Promise<Found> {
  if (isWithin(path, leftOut)) return { path, isWorth: false, skipped: [] };
  const info = await lstat(path);
  if (!info.isDirectory()) return isCopied(info) ? { path, isWorth: true, skipped: [] } : { path, isWorth: false, skipped: [path] };
  const inside: Found[] = [];
  for (const name of await listing(path)) inside.push(await found(join(path, name), leftOut));
  return { path, isWorth: inside.some((one) => one.isWorth), skipped: inside.flatMap((one) => one.skipped) };
}

function temporaryFolder(repo: Repo, tree: string, track: string): string | undefined {
  const { tmpdir } = repo.config.commands;
  if (tmpdir === undefined) return undefined;
  const scratch = join(tree, SCRATCH_ROOT);
  const folder = resolve(tree, tmpdir.replaceAll("{track}", track));
  return folder.startsWith(`${scratch}${sep}`) && folder !== join(scratch, safeName(track)) ? folder : undefined;
}

async function leftOutIn(tree: string, folder: string | undefined): Promise<Pick<Kept, "leftOut">> {
  if (folder === undefined || !(await isPresent(folder))) return {};
  return { leftOut: relative(tree, folder) };
}

async function topLevel(scratch: string, own: string): Promise<string[]> {
  const paths: string[] = [];
  for (const name of (await listing(scratch)).filter((one) => one !== RUNNER_FOLDER)) {
    const path = join(scratch, name);
    const isOwnFolder = name === own && (await lstat(path)).isDirectory();
    paths.push(...(isOwnFolder ? (await listing(path)).map((child) => join(path, child)) : [path]));
  }
  return paths;
}

const copiedOnly = (leftOut: string | undefined) => async (from: string): Promise<boolean> => !isWithin(from, leftOut) && isCopied(await lstat(from));

const copied = (from: string, to: string, leftOut: string | undefined): Promise<void> => cp(from, to, { recursive: true, verbatimSymlinks: true, filter: copiedOnly(leftOut) });

export const discardKept = (folder: string): Promise<void> => rm(folder, { recursive: true, force: true });

const stampOf = (now: Date): string => `${now.toISOString().slice(0, 19).replaceAll(":", "-")}Z`;

async function freeFolder(base: string, now: Date): Promise<string> {
  if (!(await isPresent(base))) return base;
  const stamped = `${base}-${stampOf(now)}`;
  for (let count = 1; ; count += 1) {
    const candidate = count === 1 ? stamped : `${stamped}-${count}`;
    if (!(await isPresent(candidate))) return candidate;
  }
}

async function freeName(folder: string, name: string): Promise<string> {
  for (let count = 1; ; count += 1) {
    const candidate = count === 1 ? name : `${name}-${count}`;
    if (!(await isPresent(join(folder, candidate)))) return join(folder, candidate);
  }
}

function skippedIn(tree: string, all: readonly Found[]): Pick<Kept, "skipped"> {
  const paths = all.flatMap((one) => one.skipped).map((path) => relative(tree, path)).sort();
  return paths.length === 0 ? {} : { skipped: { total: paths.length, paths: paths.slice(0, MOST_NAMED_SKIPPED) } };
}

async function copiedInto(folder: string, worth: readonly string[], leftOut: string | undefined): Promise<void> {
  await mkdir(folder, { recursive: true });
  try {
    for (const path of worth) await copied(path, await freeName(folder, basename(path)), leftOut);
  } catch (error: unknown) {
    await discardKept(folder);
    throw error;
  }
}

export async function keepScratch(repo: Repo, tree: string, track: string, now: Date): Promise<Kept> {
  const own = safeName(track);
  const temporary = temporaryFolder(repo, tree, track);
  const all: Found[] = [];
  for (const path of await topLevel(join(tree, SCRATCH_ROOT), own)) all.push(await found(path, temporary));
  const worth = all.filter((one) => one.isWorth).map((one) => one.path);
  const said = { ...skippedIn(tree, all), ...(await leftOutIn(tree, temporary)) };
  if (worth.length === 0) return said;
  const folder = await freeFolder(join(repo.root, SCRATCH_ROOT, CLOSED_FOLDER, own), now);
  await copiedInto(folder, worth, temporary);
  return { folder, ...said };
}
