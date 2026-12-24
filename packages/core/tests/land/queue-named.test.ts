import { describe, expect, test } from "vitest";
import { joinQueue, queueFile } from "../../src/land/queue.ts";
import { Records } from "../../src/store/records.ts";
import { commitOn, edit } from "../support/landing.ts";
import { advance } from "../../src/land/turn.ts";
import { ready, runHead, type Queued } from "../support/queue.ts";
import { sh } from "../support/repo.ts";

async function planned(q: Queued): Promise<void> {
  await new Records(q.repo).update((ledger) => ({ ledger: { ...ledger, milestones: [{ id: "M2", stage: "A", name: "reader", track: "data", weight: 1, tasks: [{ id: "5 the fix", track: "data", status: "planned", also: [] }, { id: "6 the rest", track: "data", status: "planned", also: [] }] }] }, message: "planned" }));
}

async function named(q: Queued, file: string, subject: string, trailer?: string): Promise<string> {
  await edit(q.tree, file);
  await sh(q.tree, ["add", "--", file]);
  await sh(q.tree, ["commit", "-q", "-m", subject, ...(trailer === undefined ? [] : ["-m", trailer])]);
  return sh(q.tree, ["rev-parse", "--short=7", "HEAD"]);
}

const tickets = async (q: Queued) => (await queueFile(q.repo).read()).tickets;

describe("a landing with no task that checks its tip only, or is built under questions", () => {
  test("is taken when every commit it brings names a planned task, its new commit's message too", async () => {
    const q = await ready();
    await planned(q);
    await named(q, "src/a.rs", "feat: a", "Task: M2:5 the fix");
    await edit(q.tree, "src/b.rs");

    const ticket = await joinQueue(q.repo, q.session, { files: ["src/b.rs"], message: "feat: b\n\nTask: M2:6 the rest\n", check: "tip" });

    expect(ticket).toMatchObject({ check: "tip" });
    expect(ticket.target).toBeUndefined();
  });

  test("is refused, naming the commit, when one of its commits names nothing, and no ticket is made", async () => {
    const q = await ready();
    await planned(q);
    await named(q, "src/a.rs", "feat: a", "Task: M2:5 the fix");
    const bare = await named(q, "src/b.rs", "feat: b");

    const refused = joinQueue(q.repo, q.session, { files: [], check: "tip" });

    await expect(refused).rejects.toThrow(`a landing that checks its tip only is recorded on a task: give the landing its milestone and task, or end each commit's message with a trailer that names a planned task (Task: MILESTONE:TASK): ${bare} 'feat: b' names no task`);
    expect(await tickets(q)).toEqual([]);
  });

  test("is refused when its new commit's message names nothing, or a commit names a task the ledger lacks", async () => {
    const q = await ready();
    await planned(q);
    const elsewhere = await named(q, "src/a.rs", "feat: a", "Task: M2:7");
    await edit(q.tree, "src/b.rs");

    const refused = joinQueue(q.repo, q.session, { files: ["src/b.rs"], message: "feat: b\n", check: "tip" });

    await expect(refused).rejects.toThrow(`: ${elsewhere} 'feat: a': '7' is not planned in M2; the new commit 'feat: b' names no task`);
  });

  test("under takes the same rule, and the ticket keeps the questions for the tasks its commits name", async () => {
    const q = await ready();
    await planned(q);
    await named(q, "src/a.rs", "feat: a", "Task: M2:5 the fix");
    await commitOn(q.tree, "src/b.rs", "feat: b");

    const refused = joinQueue(q.repo, q.session, { files: [], under: ["Q-1"] });
    await expect(refused).rejects.toThrow("under is recorded on a task: give the landing its milestone and task, or end each commit's message with a trailer that names a planned task (Task: MILESTONE:TASK)");

    await sh(q.tree, ["reset", "-q", "--hard", "HEAD~1"]);
    const ticket = await joinQueue(q.repo, q.session, { files: [], under: ["Q-1"] });
    expect(ticket.under).toEqual(["Q-1"]);
  });

  test("one that brings no commit at all is refused, since it would record nothing", async () => {
    const q = await ready();
    await planned(q);

    await expect(joinQueue(q.repo, q.session, { files: [], check: "tip" })).rejects.toThrow("(Task: MILESTONE:TASK): it brings no commit");
  });

  test("lands through the queue, and its own recording keeps checked tip on each task its commits name", async () => {
    const q = await ready();
    await planned(q);
    await named(q, "src/a.rs", "feat: a", "Task: M2:5 the fix");
    await named(q, "src/b.rs", "feat: b", "Task: M2:6 the rest");
    const ticket = await joinQueue(q.repo, q.session, { files: [], check: "tip" });

    await advance(q.repo);
    expect(await runHead(q.repo)).toBe(0);
    await advance(q.repo);

    const tasks = (await new Records(q.repo).readLedger()).milestones[0]?.tasks;
    expect((await tickets(q)).find((one) => one.id === ticket.id)).toMatchObject({ state: "landed" });
    expect(tasks?.map((task) => ({ id: task.id, status: task.status, checked: task.checked }))).toEqual([{ id: "5 the fix", status: "landed", checked: "tip" }, { id: "6 the rest", status: "landed", checked: "tip" }]);
    expect(await sh(q.root, ["log", "--format=%s", "-2", "main"])).toBe("feat: b\nfeat: a");
  });

  test("a commit made after the join that names nothing fails the turn of a tip-only landing, with the join's words, and main does not move", async () => {
    const q = await ready();
    await planned(q);
    await named(q, "src/a.rs", "feat: a", "Task: M2:5 the fix");
    const ticket = await joinQueue(q.repo, q.session, { files: [], check: "tip" });
    const late = await named(q, "src/b.rs", "feat: b, late");
    const main = await sh(q.root, ["rev-parse", "main"]);

    await advance(q.repo);

    const failed = (await tickets(q)).find((one) => one.id === ticket.id);
    expect(failed?.state).toBe("failed");
    expect(failed?.problem).toContain(`a landing that checks its tip only is recorded on a task: give the landing its milestone and task, or end each commit's message with a trailer that names a planned task (Task: MILESTONE:TASK): ${late} 'feat: b, late' names no task`);
    expect(await sh(q.root, ["rev-parse", "main"])).toBe(main);
  });

  test("a landing with no task that checks each commit lands as before, whatever its commits name", async () => {
    const q = await ready();
    await planned(q);
    await named(q, "src/a.rs", "feat: a");

    expect(await joinQueue(q.repo, q.session, { files: [] })).toMatchObject({ state: "queued" });
  });
});
