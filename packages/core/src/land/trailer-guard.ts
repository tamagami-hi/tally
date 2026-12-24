import { TallyError } from "../errors.ts";
import { NO_OWNER } from "../ledger/items.ts";
import { refOf, splitRef } from "../ledger/refs.ts";
import type { NamedCommit } from "../ledger/trailers.ts";
import type { Ledger } from "../schema/ledger.ts";
import { mayWrite } from "../state/sessions.ts";
import type { Repo } from "../store/records.ts";

export interface Said {
  said: string;
  names: readonly string[];
}

export const GUARD_WAY = "a task is landed by its own track's landing or by an operator session: land it there, or take the trailer out";

export const saidOf = (one: Pick<NamedCommit, "commit" | "subject" | "names">): Said => ({ said: `${one.commit} '${one.subject}'`, names: one.names });

function ownerOf(ledger: Ledger, name: string): string | undefined {
  const ref = splitRef(name);
  if (ref === undefined) return undefined;
  return ledger.milestones.find((one) => one.id === ref.milestone)?.tasks.find((task) => task.id === ref.task)?.track;
}

function outside(repo: Repo, ledger: Ledger, track: string, one: Said): string[] {
  return [...new Set(one.names)].flatMap((name) => {
    const owner = ownerOf(ledger, name);
    if (owner === undefined || mayWrite(repo, { track }, owner)) return [];
    const ref = splitRef(name);
    const whose = owner === NO_OWNER ? "a task of no track, which an operator session lands" : `a task of track ${owner}`;
    return ref === undefined ? [] : [`${one.said} names ${refOf(ref.milestone, ref.task)}, ${whose}`];
  });
}

export function assertTrailersWritable(repo: Repo, ledger: Ledger, track: string, said: readonly Said[]): void {
  const outsideTrack = said.flatMap((one) => outside(repo, ledger, track, one));
  if (outsideTrack.length > 0) throw new TallyError(`${track}'s landing may not record what its commits name: ${outsideTrack.join("; ")}; ${GUARD_WAY}`);
}
