import type { Ledger } from "../schema/ledger.ts";
import { hashOfLine } from "./owed.ts";
import { judgeNames, trailersOfCommits } from "./trailers.ts";

export const MOST_NAMED_SHOWN = 10;

export interface NamedLeft {
  commit: string;
  subject: string;
  names: string[];
  why: string;
}

export interface NamedCommits {
  total: number;
  shown: NamedLeft[];
}

export async function namedLeft(root: string, ledger: Ledger, missing: readonly string[]): Promise<NamedCommits> {
  const read = await trailersOfCommits(root, missing.map(hashOfLine));
  const left = read.flatMap((one): NamedLeft[] => {
    const verdict = judgeNames(ledger, one.names);
    return verdict.kind === "left" ? [{ commit: one.commit, subject: one.subject, names: one.names, why: verdict.why }] : [];
  });
  return { total: left.length, shown: left.slice(0, MOST_NAMED_SHOWN) };
}

export function namedLine(named: NamedCommits): string | undefined {
  if (named.total === 0) return undefined;
  const who = named.total === 1 ? "1 commit on main names" : `${named.total} commits on main name`;
  const each = named.shown.map((one) => `${one.commit} '${one.subject}': ${one.why}`).join("; ");
  const more = named.total > named.shown.length ? `; and ${named.total - named.shown.length} more` : "";
  return `${who} in a Task trailer what the ledger does not have: ${each}${more}`;
}
