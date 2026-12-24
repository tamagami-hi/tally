import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { TallyError, messageOf } from "../errors.ts";
import { asIdentity, gitMust } from "../git/run.ts";
import type { Landing, Track } from "../schema/config.ts";
import type { Repo } from "../store/records.ts";
import { LANDING_RETRIES, withLock } from "../store/lock.ts";
import { assertBaseLanded } from "../tracks/on.ts";
import { assertLinksFound } from "./checkout.ts";
import type { LineTiming } from "./line-shell.ts";
import { linedTests } from "./line-wrap.ts";
import { checkArguments, checkTrackPaths, checkWorktree, type LandOptions } from "./checks.ts";
import { testCommits, undoCommit } from "./clean.ts";
import { branchBrings, branchChanges, checkCheckout, filesChanged } from "./operator.ts";
import { markLanding } from "./marker.ts";
import { checkDirectTrailers, checkLandingTrailers } from "./named-join.ts";
import { fingerprint, statePath, trackOf, worktreeOf } from "./paths.ts";
import { spawnTests, type RunTests } from "./run-tests.ts";
import { stageNamed } from "./stage.ts";

export type { LandOptions } from "./checks.ts";
export { spawnTests } from "./run-tests.ts";

export interface LandDeps {
  runTests: RunTests;
  log: (line: string) => void;
  afterTests?: () => Promise<void>;
  lineTiming?: LineTiming;
}

export interface Landed {
  track: string;
  head: string;
  commits: string[];
  marker?: string;
}

export const defaultDeps: LandDeps = { runTests: spawnTests, log: (line) => process.stdout.write(`${line}\n`) };

export async function landingEnvironment(repo: Repo, tree: string, track: string): Promise<NodeJS.ProcessEnv> {
  const env: NodeJS.ProcessEnv = { ...process.env, ...repo.config.commands.env };
  for (const name of repo.config.commands.unset) delete env[name];
  if (repo.config.commands.tmpdir !== undefined) {
    const tmp = resolve(tree, repo.config.commands.tmpdir.replaceAll("{track}", track));
    await mkdir(tmp, { recursive: true });
    env["TMPDIR"] = tmp;
  }
  return env;
}

interface Attempt {
  repo: Repo;
  options: LandOptions;
  deps: LandDeps;
  track: Track;
  tree: string;
  main: string;
}

async function reuseVerification({ repo, deps, tree }: Attempt, verified: string): Promise<void> {
  if ((await fingerprint(tree, repo.config)) !== verified) throw new TallyError("track code differs from the verification; task preserved");
  deps.log(`reusing recorded verification of unchanged code ${verified}`);
}

async function commitNamedFiles({ repo, options, tree }: Attempt): Promise<void> {
  if (options.messageFile === undefined) return;
  await stageNamed(tree, options.files);
  await gitMust(tree, [...asIdentity(repo.config.identity), "commit", "--file", resolve(options.messageFile)]);
}

async function fastForward({ repo, main }: Attempt, target: string): Promise<void> {
  const { root, config } = repo;
  if ((await gitMust(root, ["rev-parse", config.mainBranch])) !== main) {
    throw new TallyError("main moved outside the landing lock; task preserved, retry");
  }
  await gitMust(root, ["merge", "--ff-only", target]);
}

async function assertLands({ repo, options, track, tree, main }: Attempt, tip: string): Promise<void> {
  checkTrackPaths(track, { files: options.files, committed: await filesChanged(tree, `${main}..${tip}`) }, true);
  await checkLandingTrailers(repo, track, tree, `${main}..${tip}`);
}

async function landInWorktree(attempt: Attempt): Promise<void> {
  const { repo, options, deps, track, tree } = attempt;
  await gitMust(tree, ["diff", "--check"]);
  if (options.verifiedCode !== undefined) await reuseVerification(attempt, options.verifiedCode);
  else await deps.runTests(tree, track.test ?? repo.config.commands.test, await landingEnvironment(repo, tree, track.name));
  const before = await gitMust(tree, ["rev-parse", "HEAD"]);
  await commitNamedFiles(attempt);
  const tip = await gitMust(tree, ["rev-parse", "HEAD"]);
  try {
    await assertLands(attempt, tip);
  } catch (error: unknown) {
    if (tip === before) throw error;
    throw new TallyError(`${messageOf(error)}; ${await undoCommit(tree, before, tip)}`);
  }
  await deps.afterTests?.();
  await fastForward(attempt, tip);
}

async function testWhatLands(attempt: Attempt, landing: Landing, tip: string): Promise<void> {
  const { repo, deps, track, tree, main } = attempt;
  await testCommits({
    tree,
    root: repo.root,
    track: track.name,
    range: `${main}..${tip}`,
    command: track.test ?? repo.config.commands.test,
    env: await landingEnvironment(repo, tree, track.name),
    landing,
    runTests: deps.runTests,
    log: deps.log,
  });
}

async function landTested(attempt: Attempt, landing: Landing): Promise<void> {
  const { options, deps, tree } = attempt;
  await gitMust(tree, ["diff", "--check", "--", ...options.files]);
  if (options.verifiedCode !== undefined) await reuseVerification(attempt, options.verifiedCode);
  const before = await gitMust(tree, ["rev-parse", "HEAD"]);
  await commitNamedFiles(attempt);
  const tip = await gitMust(tree, ["rev-parse", "HEAD"]);
  try {
    await assertLands(attempt, tip);
    if (options.verifiedCode === undefined) await testWhatLands(attempt, landing, tip);
    await deps.afterTests?.();
    await fastForward(attempt, tip);
  } catch (error: unknown) {
    if (tip === before) throw error;
    throw new TallyError(`${messageOf(error)}; ${await undoCommit(tree, before, tip)}`);
  }
}

async function markedOrSaid(repo: Repo, commits: readonly string[], deps: LandDeps): Promise<string | undefined> {
  try {
    return await markLanding(repo, commits);
  } catch (error: unknown) {
    deps.log(`the landing's mark could not be written, so it landed without one: ${messageOf(error)}; the service's pickup may record its commits from their trailers before its target is`);
    return undefined;
  }
}

export async function landTrack(repo: Repo, options: LandOptions, deps: LandDeps = defaultDeps): Promise<Landed> {
  const { config, root } = repo;
  checkArguments(options, config);
  const track = trackOf(config, options.track);
  const tree = worktreeOf(repo, track);
  return withLock(statePath(repo, "locks", "landing.lock"), async () => {
    await assertBaseLanded(repo, track.name);
    const committed = await branchChanges(repo, track.branch);
    checkTrackPaths(track, { files: options.files, committed: await branchBrings(repo, track.branch, committed) });
    await checkDirectTrailers(repo, track, options.messageFile === undefined ? undefined : resolve(options.messageFile));
    if (options.verifiedCode === undefined) await assertLinksFound(tree, root, config.commands.landing?.link ?? []);
    await checkCheckout(repo, [...options.files, ...committed]);
    await checkWorktree(tree, track.branch, options, config);
    if (options.verifiedCode !== undefined && (await fingerprint(root, config)) !== options.verifiedCode) {
      throw new TallyError("main code differs from the verification; task preserved, recheck changed code");
    }
    const main = await gitMust(root, ["rev-parse", config.mainBranch]);
    await gitMust(tree, ["rebase", "--autostash", config.mainBranch]);
    const attempt: Attempt = { repo, options, deps: { ...deps, runTests: linedTests(repo, track.name, deps.runTests, deps.lineTiming) }, track, tree, main };
    const { landing } = config.commands;
    await (landing === undefined ? landInWorktree(attempt) : landTested(attempt, landing));
    const head = await gitMust(root, ["rev-parse", "--short=7", "HEAD"]);
    const commits = (await gitMust(root, ["log", "--reverse", "--format=%h", "--abbrev=7", `${main}..HEAD`])).split("\n").filter((line) => line !== "");
    deps.log(`${track.name} landed at ${head}`);
    const marker = options.withTarget === true && commits.length > 0 ? await markedOrSaid(repo, commits, deps) : undefined;
    return { track: track.name, head, commits, ...(marker === undefined ? {} : { marker }) };
  }, LANDING_RETRIES);
}

export function messagePath(repo: Repo, file: string): string {
  return resolve(repo.root, file);
}

export const landingLock = (repo: Repo): string => join(statePath(repo, "locks"), "landing.lock");
