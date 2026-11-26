import { constants } from "node:fs";
import { access, chmod, lstat, readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { TallyError, namedList } from "../errors.ts";

export type MakeWritable = (folder: string) => Promise<void>;

const OWNER_ALL = 0o700;
const MODE_BITS = 0o7777;
const MOST_NAMED_STUCK = 5;
const EVERYTHING = constants.R_OK | constants.W_OK | constants.X_OK;

export const ownerMayAll: MakeWritable = async (folder) => {
  const { mode } = await lstat(folder);
  if ((mode & OWNER_ALL) !== OWNER_ALL) await chmod(folder, (mode | OWNER_ALL) & MODE_BITS);
};

const isUsable = (folder: string): Promise<boolean> => access(folder, EVERYTHING).then(() => true, () => false);

const isEmpty = (folder: string): Promise<boolean> => readdir(folder).then((names) => names.length === 0, () => false);

const madeWritable = (folder: string, makeWritable: MakeWritable): Promise<boolean> => makeWritable(folder).then(() => true, () => false);

async function stuckIn(folder: string, makeWritable: MakeWritable): Promise<string[]> {
  if (!(await isUsable(folder)) && !(await madeWritable(folder, makeWritable))) return (await isEmpty(folder)) ? [] : [folder];
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => undefined);
  if (entries === undefined) return [folder];
  const stuck: string[] = [];
  for (const entry of entries) if (entry.isDirectory()) stuck.push(...(await stuckIn(join(folder, entry.name), makeWritable)));
  return stuck;
}

const folders = (count: number): string => (count === 1 ? "1 folder" : `${count} folders`);

export async function assertRemovable(tree: string, track: string, makeWritable: MakeWritable): Promise<void> {
  const stuck = (await stuckIn(tree, makeWritable)).map((folder) => relative(tree, folder) || ".").sort();
  if (stuck.length === 0) return;
  const them = stuck.length === 1 ? "it" : "them";
  throw new TallyError(`track ${track}'s worktree holds ${folders(stuck.length)} that tally can neither write nor make writable, so git could not remove ${them}: ${namedList(stuck, MOST_NAMED_STUCK)}; remove ${them}, or change their owner, then close the track again`);
}

export async function writableFolders(folder: string): Promise<void> {
  await ownerMayAll(folder);
  for (const entry of await readdir(folder, { withFileTypes: true })) if (entry.isDirectory()) await writableFolders(join(folder, entry.name));
}
