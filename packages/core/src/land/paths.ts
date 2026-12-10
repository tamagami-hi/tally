import { isAbsolute, join } from "node:path";
import { TallyError } from "../errors.ts";
import { gitMust } from "../git/run.ts";
import type { Config, Track } from "../schema/config.ts";
import type { Repo } from "../store/records.ts";

export { STATE_DIR } from "../repos/home.ts";

export function statePath(repo: Pick<Repo, "stateDir">, ...parts: string[]): string {
  return join(repo.stateDir, ...parts);
}

export function trackOf(config: Config, name: string): Track {
  const track = config.tracks.find((t) => t.name === name);
  if (track === undefined) {
    throw new TallyError(`no track '${name}'; known: ${config.tracks.map((t) => t.name).join(", ")}`);
  }
  return track;
}

export function worktreeOf(repo: Repo, track: Track): string {
  return isAbsolute(track.worktree) ? track.worktree : join(repo.root, track.worktree);
}

export async function fingerprint(dir: string, config: Config): Promise<string> {
  const excludes = config.fingerprint.exclude.map((pattern) => `:(exclude)${pattern}`);
  return gitMust(dir, ["log", "-1", "--format=%h", "--", ...config.fingerprint.paths, ...excludes]);
}

const TRAILING_SLASHES = /\/+$/;
const REPEATED_SLASHES = /\/{2,}/g;
const LEADING_HERE = /^(?:\.\/+)+/;
const HERE = ".";

export function normalPath(path: string): string {
  const stripped = path.trim().replace(REPEATED_SLASHES, "/").replace(TRAILING_SLASHES, "").replace(LEADING_HERE, "");
  return stripped === HERE ? "" : stripped;
}

export const namedFile = (file: string): string => file.replace(LEADING_HERE, "");

export function isUnder(paths: readonly string[], file: string): boolean {
  return paths.map(normalPath).some((path) => path === "" || file === path || file.startsWith(`${path}/`));
}

export function isDocumentation(path: string, config: Config): boolean {
  return path.endsWith(".md") || path.startsWith(`${config.docsDir}/`);
}
