import { isAbsolute } from "node:path";
import { TallyError, namedList } from "../errors.ts";
import { currentBranch, porcelain } from "../git/refs.ts";
import { gitMust } from "../git/run.ts";
import type { Config, Track } from "../schema/config.ts";
import { isDocumentation, isUnder, namedFile, normalPath } from "./paths.ts";

export interface LandOptions {
  track: string;
  files: readonly string[];
  messageFile?: string;
  verifiedCode?: string;
  withTarget?: boolean;
}

export function checkArguments(options: LandOptions, config: Config): void {
  for (const name of options.files) {
    if (isAbsolute(name) || name.split("/").includes("..")) throw new TallyError(`file must be relative to the worktree: ${name}`);
  }
  if ((options.messageFile !== undefined) !== (options.files.length > 0)) {
    throw new TallyError("a new commit needs both --message and explicit files");
  }
  if (options.verifiedCode !== undefined && options.files.some((name) => !isDocumentation(name, config))) {
    throw new TallyError("--verified-code is only for documentation/evidence on already checked code");
  }
}

const namesOf = (out: string): string[] => out.split("\0").filter((name) => name !== "");

export interface Brought {
  files: readonly string[];
  committed: readonly string[];
}

export const WIDEN = "track_edit with addPaths widens a track, which an operator session or a session of its parent track does";

const outsideOf = (paths: readonly string[], files: readonly string[]): string[] => [...new Set(files)].filter((file) => !isUnder(paths, file));

export const REBASE_ONTO_MAIN = "if main already holds those changes, rebase the branch onto main";

export function checkTrackPaths(track: Track, brought: Brought, rebased = false): void {
  const { name, branch, paths = [] } = track;
  if (paths.length === 0) return;
  const given = brought.files.map(namedFile);
  const named = outsideOf(paths, given);
  const committed = outsideOf(paths, brought.committed).filter((file) => !given.includes(file));
  if (named.length === 0 && committed.length === 0) return;
  const where = [...(named.length === 0 ? [] : [`named in files: ${namedList(named)}`]), ...(committed.length === 0 ? [] : [`already committed on ${branch}: ${namedList(committed)}`])];
  const rebase = committed.length === 0 || rebased ? "" : `; ${REBASE_ONTO_MAIN}`;
  throw new TallyError(`${name} lands only ${paths.map(normalPath).join(", ")}, and this landing brings files outside them: ${where.join("; ")}; ${WIDEN}${rebase}`);
}

export async function checkWorktree(tree: string, branch: string, options: LandOptions, config: Config): Promise<void> {
  if ((await currentBranch(tree)) !== branch) throw new TallyError("worktree is not on its track branch");
  const staged = namesOf(await gitMust(tree, ["diff", "--cached", "--name-only", "-z"]));
  if (staged.some((name) => !options.files.includes(name))) throw new TallyError("unrelated staged files; left untouched");
  if (options.messageFile === undefined && (await porcelain(tree)).length > 0) {
    throw new TallyError("commit the task with --message and explicit files");
  }
  if (options.verifiedCode !== undefined) {
    const working = [
      ...namesOf(await gitMust(tree, ["diff", "HEAD", "--name-only", "-z"])),
      ...namesOf(await gitMust(tree, ["ls-files", "--others", "--exclude-standard", "-z"])),
    ];
    if (working.some((name) => !isDocumentation(name, config))) {
      throw new TallyError("uncommitted code cannot reuse verification; task preserved");
    }
  }
}
