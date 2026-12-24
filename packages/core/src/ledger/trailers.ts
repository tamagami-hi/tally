import { gitMust } from "../git/run.ts";
import type { Ledger } from "../schema/ledger.ts";
import { splitRef, type TaskRef } from "./refs.ts";

export const TASK_TRAILER = "Task";
export const OTHER_NAME = "other";

export interface NamedCommit {
  commit: string;
  subject: string;
  names: string[];
}

export type Verdict = { kind: "none" } | { kind: "other" } | { kind: "tasks"; refs: TaskRef[] } | { kind: "left"; why: string };

const END_OF_COMMIT = "\0";
const END_OF_FIELD = "\u001f";
const END_OF_NAME = "\u001e";
const FORMAT = `format:%h${END_OF_FIELD}%s${END_OF_FIELD}%(trailers:key=${TASK_TRAILER},valueonly,unfold,separator=%x1e)`;
const KEY_END = ":";

function parsed(out: string): NamedCommit[] {
  return out.split(END_OF_COMMIT).filter((entry) => entry !== "").map((entry) => {
    const [commit = "", subject = "", names = ""] = entry.split(END_OF_FIELD);
    return { commit: commit.replace(/^\n/, ""), subject, names: names.split(END_OF_NAME).filter((name) => name !== "") };
  });
}

const logged = async (root: string, args: readonly string[]): Promise<NamedCommit[]> => parsed(await gitMust(root, ["log", "-z", "--abbrev=7", `--format=${FORMAT}`, ...args]));

export async function trailersOfCommits(root: string, commits: readonly string[]): Promise<NamedCommit[]> {
  if (commits.length === 0) return [];
  return logged(root, ["--no-walk=unsorted", "--end-of-options", ...commits]);
}

export async function trailersOfRange(root: string, range: readonly string[]): Promise<NamedCommit[]> {
  return logged(root, [...range.slice(0, -1), "--end-of-options", ...range.slice(-1)]);
}

export async function messageNames(root: string, file: string): Promise<string[]> {
  const lines = (await gitMust(root, ["interpret-trailers", "--parse", "--", file])).split("\n");
  return lines.flatMap((line) => {
    const cut = line.indexOf(KEY_END);
    if (cut === -1 || line.slice(0, cut).trim().toLowerCase() !== TASK_TRAILER.toLowerCase()) return [];
    const name = line.slice(cut + 1).trim();
    return name === "" ? [] : [name];
  });
}

function whyLeft(ledger: Ledger, name: string): string | undefined {
  const ref = splitRef(name);
  if (ref === undefined) return `'${name}' is not MILESTONE:TASK`;
  const milestone = ledger.milestones.find((one) => one.id === ref.milestone);
  if (milestone === undefined) return `no milestone '${ref.milestone}'`;
  return milestone.tasks.some((task) => task.id === ref.task) ? undefined : `'${ref.task}' is not planned in ${ref.milestone}`;
}

export function judgeNames(ledger: Ledger, names: readonly string[]): Verdict {
  if (names.length === 0) return { kind: "none" };
  const others = names.filter((name) => name === OTHER_NAME).length;
  if (others === names.length) return { kind: "other" };
  if (others > 0) return { kind: "left", why: "it names other and a task" };
  const whys = [...new Set(names.flatMap((name) => whyLeft(ledger, name) ?? []))];
  if (whys.length > 0) return { kind: "left", why: whys.join("; ") };
  const refs = [...new Set(names)].flatMap((name) => splitRef(name) ?? []);
  return { kind: "tasks", refs };
}
