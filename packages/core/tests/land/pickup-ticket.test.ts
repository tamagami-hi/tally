import { describe, expect, test } from "vitest";
import { findMilestone, findTask } from "../../src/ledger/items.ts";
import { pickUpCommits } from "../../src/land/pickup.ts";
import { queueFile, type Ticket } from "../../src/land/queue.ts";
import { awaitsRecording } from "../../src/land/ticket-files.ts";
import { recordLanded } from "../../src/land/turn.ts";
import { Records, type Repo } from "../../src/store/records.ts";
import { edit } from "../support/landing.ts";
import { ready, type Queued } from "../support/queue.ts";
import { sh } from "../support/repo.ts";

const NOW = new Date("2026-12-24T10:00:00.000Z");
const later = (seconds: number): Date => new Date(NOW.getTime() + seconds * 1_000);

async function planned(q: Queued): Promise<void> {
  await new Records(q.repo).update((ledger) => ({ ledger: { ...ledger, milestones: [{ id: "M2", stage: "A", name: "reader", track: "data", weight: 1, tasks: [{ id: "5 the fix", track: "data", status: "planned", also: [] }, { id: "6 the rest", track: "data", status: "planned", also: [] }] }] }, message: "planned" }));
}

async function onBranch(q: Queued, file: string, subject: string, trailer?: string): Promise<string> {
  await edit(q.tree, file);
  await sh(q.tree, ["add", "--", file]);
  await sh(q.tree, ["commit", "-q", "-m", subject, ...(trailer === undefined ? [] : ["-m", trailer])]);
  return sh(q.tree, ["rev-parse", "--short=7", "HEAD"]);
}

async function landedBy(q: Queued, commits: string[], more: Partial<Ticket>): Promise<Ticket> {
  await sh(q.root, ["merge", "--ff-only", "-q", "track/data"]);
  const ticket: Ticket = { id: "t1", sessionId: q.session.id, track: "data", agent: "claude", worktree: q.tree, files: [], state: "landed", since: NOW.toISOString(), attempts: 1, endedAt: NOW.toISOString(), landed: { head: commits.at(-1)!, commits }, ...more };
  await queueFile(q.repo).update((queue) => ({ value: { tickets: [...queue.tickets, ticket] }, result: undefined }));
  return ticket;
}

const taskOf = async (repo: Repo, task: string) => findTask(findMilestone(await new Records(repo).readLedger(), "M2"), task);
const recordingOf = async (repo: Repo, id: string) => (await queueFile(repo).read()).tickets.find((one) => one.id === id)?.landed?.recording;

describe("a landing with no task, recorded from its commits' trailers", () => {
  test("records each task its commits name, keeping checked tip and under, and says so in its recording", async () => {
    const q = await ready();
    await planned(q);
    const first = await onBranch(q, "src/a.rs", "feat: a", "Task: M2:5 the fix");
    const second = await onBranch(q, "src/b.rs", "feat: b", "Task: M2:6 the rest");
    const ticket = await landedBy(q, [first, second], { check: "tip", under: ["Q-3"] });

    await recordLanded(q.repo, ticket, later(1));

    expect(await taskOf(q.repo, "5 the fix")).toMatchObject({ status: "landed", commit: first, checked: "tip", under: ["Q-3"] });
    expect(await taskOf(q.repo, "6 the rest")).toMatchObject({ status: "landed", commit: second, checked: "tip", under: ["Q-3"] });
    expect(await recordingOf(q.repo, ticket.id)).toBe(`M2 '5 the fix': landed at ${first}; M2 '6 the rest': landed at ${second}`);
  });

  test("whose commits name nothing says nothing, as before, and its end is not held back", async () => {
    const q = await ready();
    await planned(q);
    const commit = await onBranch(q, "src/a.rs", "feat: a");
    const ticket = await landedBy(q, [commit], {});

    await recordLanded(q.repo, ticket, later(1));

    const after = (await queueFile(q.repo).read()).tickets.find((one) => one.id === ticket.id)!;
    expect(after.landed?.recording).toBeUndefined();
    expect(awaitsRecording(after, later(2))).toBe(false);
  });

  test("whose commits name tasks only in part says how many named none, and where they are listed", async () => {
    const q = await ready();
    await planned(q);
    const first = await onBranch(q, "src/a.rs", "feat: a", "Task: M2:5 the fix");
    const bare = await onBranch(q, "src/b.rs", "feat: b");
    const ticket = await landedBy(q, [first, bare], {});

    await recordLanded(q.repo, ticket, later(1));

    expect(await recordingOf(q.repo, ticket.id)).toBe(`M2 '5 the fix': landed at ${first}; 1 commit named no task, so ledger_check lists it in missing`);
  });

  test("whose commit names what the ledger lacks says where it is listed", async () => {
    const q = await ready();
    await planned(q);
    const commit = await onBranch(q, "src/a.rs", "feat: a", "Task: M2:7");
    const ticket = await landedBy(q, [commit], {});

    await recordLanded(q.repo, ticket, later(1));

    expect(await recordingOf(q.repo, ticket.id)).toBe("1 commit names what the ledger does not have, so ledger_check lists it in named");
  });
});

describe("a landing's commits, seen by the pickup and by the landing's own recording", () => {
  async function landedWithTask() {
    const q = await ready();
    await planned(q);
    const first = await onBranch(q, "src/a.rs", "feat: a", "Task: M2:5 the fix");
    const second = await onBranch(q, "src/b.rs", "feat: b");
    const ticket = await landedBy(q, [first, second], { target: { milestone: "M2", task: "5 the fix" } });
    return { q, ticket, first, second };
  }

  test("the pickup first leaves them to the recording, and the task ends as the recording alone makes it", async () => {
    const { q, ticket, first, second } = await landedWithTask();

    const picked = await pickUpCommits(q.repo, later(1));
    await recordLanded(q.repo, ticket, later(2));

    expect(picked.recorded).toEqual([]);
    expect(await taskOf(q.repo, "5 the fix")).toMatchObject({ commit: second, also: [first] });
    expect(await recordingOf(q.repo, ticket.id)).toBe(`M2 '5 the fix': landed at ${second}`);
  });

  test("the recording first leaves the pickup nothing, and the task ends the same", async () => {
    const { q, ticket, first, second } = await landedWithTask();

    await recordLanded(q.repo, ticket, later(1));
    const picked = await pickUpCommits(q.repo, later(2));

    expect(picked.recorded).toEqual([]);
    expect(await taskOf(q.repo, "5 the fix")).toMatchObject({ commit: second, also: [first] });
    expect(await recordingOf(q.repo, ticket.id)).toBe(`M2 '5 the fix': landed at ${second}`);
  });

  test("a recording that comes between the pickup's read of what main owes and its read of what is in flight leaves nothing recorded twice", async () => {
    const q = await ready();
    await planned(q);
    const commit = await onBranch(q, "src/a.rs", "feat: a", "Task: M2:6 the rest");
    const ticket = await landedBy(q, [commit], { target: { milestone: "M2", task: "5 the fix" } });

    const picked = await pickUpCommits(q.repo, later(1), undefined, () => recordLanded(q.repo, ticket, later(1)));

    expect(picked.recorded).toEqual([]);
    expect(await taskOf(q.repo, "5 the fix")).toMatchObject({ status: "landed", commit });
    expect(await taskOf(q.repo, "6 the rest")).toMatchObject({ status: "planned" });
  });

  test("a landing never recorded is the pickup's once thirty seconds have passed", async () => {
    const { q, first } = await landedWithTask();

    const soon = await pickUpCommits(q.repo, later(10));
    const late = await pickUpCommits(q.repo, later(31));

    expect(soon.recorded).toEqual([]);
    expect(late.recorded).toEqual([`M2 '5 the fix': landed at ${first}`]);
  });

  test("the commits of a ticket at its turn are its own", async () => {
    const q = await ready();
    await planned(q);
    const commit = await onBranch(q, "src/a.rs", "feat: a", "Task: M2:5 the fix");
    await sh(q.root, ["merge", "--ff-only", "-q", "track/data"]);
    const full = await sh(q.root, ["rev-parse", commit]);
    const turn = { name: "t2-1", startedAt: NOW.toISOString(), base: full, rebased: full, commits: [full], script: "/nowhere.sh", result: "/nowhere" };
    await queueFile(q.repo).update((queue) => ({ value: { tickets: [...queue.tickets, { id: "t2", sessionId: q.session.id, track: "data", agent: "claude", worktree: q.tree, files: [], state: "turn" as const, since: NOW.toISOString(), attempts: 1, turn }] }, result: undefined }));

    expect((await pickUpCommits(q.repo, later(1))).recorded).toEqual([]);
  });
});
