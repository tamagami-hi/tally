import { isAbsolute } from "node:path";
import { TallyError, namedList } from "../errors.ts";
import { currentBranch, porcelain } from "../git/refs.ts";
import { gitMust } from "../git/run.ts";
import type { Config, Track } from "../schema/config.ts";
import { isDocumentation, isUnder, normalPath } from "./paths.ts";

export interface LandOptions {
  track: string;
  files: readonly string[];
  messageFile?: string;
  verifiedCode?: string;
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

export interface Brought {
  files: readonly string[];
  committed: readonly string[];
}

export const WIDEN = "track_edit with addPaths widens a track, which an operator session or a session of its parent track does";

const outsideOf = (paths: readonly string[], files: readonly string[]): string[] => [...new Set(files.map(normalPath))].filter((file) => !isUnder(paths, file));

export function checkTrackPaths(track: Track, brought: Brought): void {
  const { name, branch, paths = [] } = track;
  if (paths.length === 0) return;
  const named = outsideOf(paths, brought.files);
  const given = new Set(brought.files.map(normalPath));
  const committed = outsideOf(paths, brought.committed).filter((file) => !given.has(file));
  if (named.length === 0 && committed.length === 0) return;
  const where = [...(named.length === 0 ? [] : [`named in files: ${namedList(named)}`]), ...(committed.length === 0 ? [] : [`already committed on ${branch}: ${namedList(committed)}`])];
  throw new TallyError(`${name} lands only ${paths.map(normalPath).join(", ")}, and this landing brings files outside them: ${where.join("; ")}; ${WIDEN}`);
}

export async function checkWorktree(tree: string, branch: string, options: LandOptions, config: Config): Promise<void> {
  if ((await currentBranch(tree)) !== branch) throw new TallyError("worktree is not on its track branch");
  const staged = (await gitMust(tree, ["diff", "--cached", "--name-only"])).split("\n").filter((l) => l.length > 0);
  if (staged.some((name) => !options.files.includes(name))) throw new TallyError("unrelated staged files; left untouched");
  if (options.messageFile === undefined && (await porcelain(tree)).length > 0) {
    throw new TallyError("commit the task with --message and explicit files");
  }
  if (options.verifiedCode !== undefined) {
    const working = [
      ...(await gitMust(tree, ["diff", "HEAD", "--name-only"])).split("\n"),
      ...(await gitMust(tree, ["ls-files", "--others", "--exclude-standard"])).split("\n"),
    ].filter((l) => l.length > 0);
    if (working.some((name) => !isDocumentation(name, config))) {
      throw new TallyError("uncommitted code cannot reuse verification; task preserved");
    }
  }
}
