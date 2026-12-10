import type { Stats } from "node:fs";
import { cp, lstat, mkdir, readdir, rm, stat } from "node:fs/promises";
import { basename, join, relative, resolve, sep } from "node:path";
import { TallyError, messageOf } from "../errors.ts";
import { landingCheckoutPath } from "../land/checkout.ts";
import { safeName } from "../records/handoffs.ts";
import { SCRATCH_ROOT } from "../state/scratch.ts";
import type { Repo } from "../store/records.ts";
import { isPresent } from "./file.ts";
import { assertRoomToKeep, type FreeSpace } from "./floor.ts";
import { writableFolders } from "./removable.ts";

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
  unchecked?: string;
}

interface Found {
  path: string;
  isWorth: boolean;
  bytes: number;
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

const isWithin = (path: string, folders: readonly string[]): boolean => folders.some((folder) => path === folder || path.startsWith(`${folder}${sep}`));

async function found(path: string, leftOut: readonly string[]): Promise<Found> {
  if (isWithin(path, leftOut)) return { path, isWorth: false, bytes: 0, skipped: [] };
  const info = await lstat(path);
  if (!info.isDirectory()) return isCopied(info) ? { path, isWorth: true, bytes: info.size, skipped: [] } : { path, isWorth: false, bytes: 0, skipped: [path] };
  const inside: Found[] = [];
  for (const name of await listing(path)) inside.push(await found(join(path, name), leftOut));
  return { path, isWorth: inside.some((one) => one.isWorth), bytes: inside.reduce((sum, one) => sum + one.bytes, 0), skipped: inside.flatMap((one) => one.skipped) };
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

const isFolderThrough = (path: string): Promise<boolean> => stat(path).then((info) => info.isDirectory(), () => false);

async function topLevel(scratch: string, own: string): Promise<string[]> {
  const paths: string[] = [];
  for (const name of (await listing(scratch)).filter((one) => one !== RUNNER_FOLDER)) {
    const path = join(scratch, name);
    const isOwnFolder = name === own && (await isFolderThrough(path));
    paths.push(...(isOwnFolder ? (await listing(path)).map((child) => join(path, child)) : [path]));
  }
  return paths.sort();
}

const copiedOnly = (leftOut: readonly string[]) => async (from: string): Promise<boolean> => !isWithin(from, leftOut) && isCopied(await lstat(from));

const copied = (from: string, to: string, leftOut: readonly string[]): Promise<void> => cp(from, to, { recursive: true, verbatimSymlinks: true, filter: copiedOnly(leftOut) });

export async function discardKept(folder: string): Promise<void> {
  if (!(await isPresent(folder))) return;
  await writableFolders(folder);
  await rm(folder, { recursive: true, force: true });
}

export async function discardedAfter(error: unknown, folder: string): Promise<never> {
  const isLeft = await discardKept(folder).then(() => false, () => true);
  if (!isLeft) throw error;
  throw new TallyError(`${messageOf(error)}; what was copied could not be removed and is left in ${folder}`);
}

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

async function copiedInto(folder: string, worth: readonly string[], leftOut: readonly string[]): Promise<void> {
  await mkdir(folder, { recursive: true });
  try {
    for (const path of worth) await copied(path, await freeName(folder, basename(path)), leftOut);
    await writableFolders(folder);
  } catch (error: unknown) {
    await discardedAfter(error, folder);
  }
}

export interface KeepOptions {
  now: Date;
  freeSpace: FreeSpace;
}

export async function keepScratch(repo: Repo, tree: string, track: string, options: KeepOptions): Promise<Kept> {
  const own = safeName(track);
  const temporary = temporaryFolder(repo, tree, track);
  const leftOut = [landingCheckoutPath(tree, track), ...(temporary === undefined ? [] : [temporary])];
  const all: Found[] = [];
  for (const path of await topLevel(join(tree, SCRATCH_ROOT), own)) all.push(await found(path, leftOut));
  const worth = all.filter((one) => one.isWorth).map((one) => one.path);
  const said = { ...skippedIn(tree, all), ...(await leftOutIn(tree, temporary)) };
  if (worth.length === 0) return said;
  const closed = join(repo.root, SCRATCH_ROOT, CLOSED_FOLDER);
  const bytes = all.reduce((sum, one) => sum + one.bytes, 0);
  const unchecked = await assertRoomToKeep({ track, scratch: join(tree, SCRATCH_ROOT), closed, bytes }, options.freeSpace);
  const folder = await freeFolder(join(closed, own), options.now);
  await copiedInto(folder, worth, leftOut);
  return { folder, ...said, ...(unchecked === undefined ? {} : { unchecked }) };
}
