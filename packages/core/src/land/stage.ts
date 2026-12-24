import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { TallyError } from "../errors.ts";
import { gitMust, gitOut } from "../git/run.ts";

const onDisk = (tree: string, file: string): Promise<boolean> => lstat(join(tree, file)).then(() => true, () => false);

async function listed(tree: string, args: readonly string[]): Promise<boolean> {
  const out = await gitOut(tree, args);
  return out !== null && out !== "";
}

const inIndex = (tree: string, file: string): Promise<boolean> => listed(tree, ["ls-files", "--cached", "-z", "--", file]);

const inHead = (tree: string, file: string): Promise<boolean> => listed(tree, ["ls-tree", "--name-only", "-z", "HEAD", "--", file]);

export const heldByNothing = (file: string): string => `the landing names ${file}, which neither the worktree, the index nor the branch's head holds`;

export async function stageNamed(tree: string, files: readonly string[]): Promise<void> {
  const staged: string[] = [];
  for (const file of files) {
    if ((await onDisk(tree, file)) || (await inIndex(tree, file))) staged.push(file);
    else if (!(await inHead(tree, file))) throw new TallyError(heldByNothing(file));
  }
  if (staged.length > 0) await gitMust(tree, ["add", "--", ...staged]);
}
