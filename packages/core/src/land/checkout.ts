import { lstat, mkdir, realpath, stat, symlink, unlink } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import type { Stats } from "node:fs";
import { TallyError, messageOf } from "../errors.ts";
import { gitMust, gitOut } from "../git/run.ts";
import { safeName } from "../records/handoffs.ts";

export function landingCheckoutPath(tree: string, track: string): string {
  return join(tree, ".temp", safeName(track), "landing");
}

async function isCheckoutOfItsOwn(path: string): Promise<boolean> {
  const top = await gitOut(path, ["rev-parse", "--show-toplevel"]);
  return top !== null && top === (await realpath(path));
}

export async function openLandingCheckout(tree: string, track: string): Promise<string> {
  const path = landingCheckoutPath(tree, track);
  if (await isCheckoutOfItsOwn(path)) return path;
  await mkdir(dirname(path), { recursive: true });
  await gitMust(tree, ["worktree", "add", "--quiet", "--force", "--detach", path, "HEAD"]);
  return path;
}

const NOT_THERE: ReadonlySet<string | undefined> = new Set(["ENOENT", "ENOTDIR"]);

async function statOrNull(path: string, read: (path: string) => Promise<Stats>): Promise<Stats | null> {
  try {
    return await read(path);
  } catch (error: unknown) {
    if (NOT_THERE.has((error as NodeJS.ErrnoException).code)) return null;
    throw new TallyError(`the landing cannot read ${path}: ${messageOf(error)}`);
  }
}

export const missingLink = (path: string): string => `the landing links ${path} for its checks, and neither the worktree nor the main checkout has one: install it in either, then land again`;

export const linkedFromMain = (path: string): string => `linked ${path} from the main checkout: the worktree has none`;

export interface LinkSource {
  source: string;
  fromMain: boolean;
}

export async function linkSource(tree: string, root: string, path: string): Promise<LinkSource> {
  const own = resolve(tree, path);
  if ((await statOrNull(own, stat)) !== null) return { source: own, fromMain: false };
  const main = resolve(root, path);
  if ((await statOrNull(main, stat)) !== null) return { source: main, fromMain: true };
  throw new TallyError(missingLink(path));
}

export async function assertLinksFound(tree: string, root: string, link: readonly string[]): Promise<void> {
  for (const path of link) await linkSource(tree, root, path);
}

async function linkInto(tree: string, root: string, checkout: string, path: string): Promise<string | undefined> {
  const target = resolve(checkout, path);
  const present = await statOrNull(target, lstat);
  if (present !== null && !present.isSymbolicLink()) throw new TallyError(`the landing cannot link ${path}: the checkout has its own, and the tests must see that`);
  const { source, fromMain } = await linkSource(tree, root, path);
  if (present !== null) await unlink(target);
  await mkdir(dirname(target), { recursive: true });
  await symlink(source, target);
  return fromMain ? linkedFromMain(path) : undefined;
}

export async function moveLandingCheckout(checkout: string, commit: string, tree: string, link: readonly string[], root = tree): Promise<string[]> {
  await gitMust(checkout, ["checkout", "--quiet", "--detach", "--force", commit]);
  await gitMust(checkout, ["clean", "--quiet", "-fd"]);
  const told: string[] = [];
  for (const path of link) {
    const line = await linkInto(tree, root, checkout, path);
    if (line !== undefined) told.push(line);
  }
  return told;
}
