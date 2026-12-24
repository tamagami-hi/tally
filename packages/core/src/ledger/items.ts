import { TallyError, namedList } from "../errors.ts";
import type { Ledger, Milestone, Task } from "../schema/ledger.ts";

export const SHORT = 7;

const EVERYONE = "all";
export const NO_OWNER = "-";

export function ownersOf(milestone: Pick<Milestone, "track" | "tasks">): string {
  if (milestone.track === EVERYONE) return EVERYONE;
  const named = [...milestone.track.split("+"), ...milestone.tasks.map((task) => task.track)].filter((track) => track !== NO_OWNER);
  return named.length === 0 ? milestone.track : [...new Set(named)].join("+");
}

export function isOwnedBy(milestone: Pick<Milestone, "track" | "tasks">, track: string): boolean {
  const owners = ownersOf(milestone);
  return owners === EVERYONE || owners.split("+").includes(track);
}

export function isClose(task: Pick<Task, "id">): boolean {
  return task.id.toLowerCase().endsWith("close");
}

export function isUnfinishedClose(task: Task): boolean {
  return isClose(task) && task.status !== "landed";
}

export function keepCloseLast(tasks: readonly Task[]): Task[] {
  return [...tasks.filter((task) => !isUnfinishedClose(task)), ...tasks.filter(isUnfinishedClose)];
}

export function addTask(tasks: readonly Task[], task: Task): Task[] {
  const ordered = keepCloseLast(tasks);
  const last = ordered[ordered.length - 1];
  if (last !== undefined && isClose(last) && !isClose(task)) {
    return [...ordered.slice(0, -1), task, last];
  }
  return [...ordered, task];
}

export function findMilestone(ledger: Ledger, id: string): Milestone {
  const found = ledger.milestones.find((milestone) => milestone.id === id);
  if (found === undefined) {
    const known = ledger.milestones.map((milestone) => milestone.id).join(", ");
    throw new TallyError(`no milestone '${id}'; known: ${known}`);
  }
  return found;
}

export function findTask(milestone: Milestone, id: string): Task | undefined {
  return milestone.tasks.find((task) => task.id === id);
}

const quoted = (id: string): string => `'${id}'`;

export function notPlanned(milestone: Pick<Milestone, "id" | "tasks">, asked: string): string {
  const ids = milestone.tasks.map((task) => task.id);
  const said = `'${asked}' is not planned in ${milestone.id}`;
  if (ids.length === 0) return `${said}; it has no tasks`;
  const begins = asked.trim() === "" ? [] : ids.filter((id) => id.startsWith(asked));
  const listed = namedList(ids.map(quoted));
  return begins.length === 1 ? `${said}; did you mean ${quoted(begins[0] ?? "")}? Its tasks: ${listed}` : `${said}; its tasks: ${listed}`;
}

const TASK_LIST = /; (?:its tasks: |did you mean |it has no tasks)[\s\S]*$/;

export const withoutTaskList = (refusal: string): string => refusal.replace(TASK_LIST, "");

export function taskIn(milestone: Milestone, id: string, then?: string): Task {
  const task = findTask(milestone, id);
  if (task === undefined) throw new TallyError(then === undefined ? notPlanned(milestone, id) : `${notPlanned(milestone, id)}; ${then}`);
  return task;
}

export function replaceMilestone(ledger: Ledger, milestone: Milestone): Ledger {
  return { ...ledger, milestones: ledger.milestones.map((m) => (m.id === milestone.id ? milestone : m)) };
}

export function knownCommits(ledger: Ledger): Set<string> {
  const known = new Set(ledger.other.map((entry) => entry.commit.slice(0, SHORT)));
  for (const milestone of ledger.milestones) {
    for (const task of milestone.tasks) {
      for (const commit of [task.commit, ...task.also]) {
        if (commit !== undefined) known.add(commit.slice(0, SHORT));
      }
    }
  }
  return known;
}
