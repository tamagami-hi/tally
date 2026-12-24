import { TallyError } from "../errors.ts";
import { gitOut } from "../git/run.ts";
import { ownCommits } from "../land/named-join.ts";
import type { Repo } from "../store/records.ts";

export interface StandsOn {
  refusal?: string;
  notice?: string;
}

export async function standsOn(repo: Repo, name: string): Promise<StandsOn> {
  const on = repo.config.tracks.find((track) => track.name === name)?.on;
  if (on === undefined) return {};
  const base = repo.config.tracks.find((track) => track.name === on);
  if (base === undefined) return { notice: `${name} stood on ${on}, which is no longer open, so it lands as any track: every commit of its branch that main does not already hold lands with it` };
  const range = ownCommits(repo, base.branch);
  const unlanded = await gitOut(repo.root, ["log", "--format=%h", ...range.slice(0, -1), "--end-of-options", ...range.slice(-1)]);
  return unlanded === null || unlanded === "" ? {} : { refusal: `${name} stands on ${on}, which has not landed; land ${on} first` };
}

export async function assertBaseLanded(repo: Repo, name: string): Promise<void> {
  const { refusal } = await standsOn(repo, name);
  if (refusal !== undefined) throw new TallyError(refusal);
}
