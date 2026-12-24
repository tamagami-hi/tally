import { describe, expect, test } from "vitest";
import { joinQueue, queueFile, ticketView } from "../../src/land/queue.ts";
import { advance } from "../../src/land/turn.ts";
import { Records, type Repo } from "../../src/store/records.ts";
import { edit } from "../support/landing.ts";
import { landing, ready, runHead } from "../support/queue.ts";
import { sh } from "../support/repo.ts";

async function planned(repo: Repo, root: string): Promise<void> {
  await new Records(repo).update((ledger) => ({ ledger: { ...ledger, milestones: [{ id: "M2", stage: "A", name: "reader", track: "data", weight: 1, tasks: [{ id: "5 the fix", track: "data", status: "planned", also: [] }] }] }, message: "planned" }));
  await sh(root, ["add", "-A"]);
  await sh(root, ["commit", "-q", "-m", "records: plan"]);
}

describe("a landing through the queue on a task the milestone does not have", () => {
  test("is refused at the join with no ticket and no commit", async () => {
    const q = await ready();
    await planned(q.repo, q.root);
    await edit(q.tree, "src/a.rs");
    const head = await q.head();

    await expect(joinQueue(q.repo, q.session, landing(["src/a.rs"], { target: { milestone: "M2", task: "5" } }))).rejects.toThrow("'5' is not planned in M2; did you mean '5 the fix'? Its tasks: '5 the fix'; give add: true to add it as a new task");

    expect((await queueFile(q.repo).read()).tickets).toEqual([]);
    expect(await q.head()).toBe(head);
  });

  test("with add lands and records the task as new", async () => {
    const q = await ready();
    await planned(q.repo, q.root);
    await edit(q.tree, "src/a.rs");

    const ticket = await joinQueue(q.repo, q.session, landing(["src/a.rs"], { target: { milestone: "M2", task: "6 the follow-up", add: true } }));
    await advance(q.repo);
    expect(await runHead(q.repo)).toBe(0);
    await advance(q.repo);

    expect((await ticketView(q.repo, ticket.id)).state).toBe("landed");
    const tasks = (await new Records(q.repo).readLedger()).milestones[0]?.tasks ?? [];
    expect(tasks.find((task) => task.id === "6 the follow-up")).toMatchObject({ track: "data", status: "landed" });
  });

  test("a milestone the ledger does not have is refused at the join, with no ticket and no commit, since 0.13.1", async () => {
    const q = await ready();
    await planned(q.repo, q.root);
    await edit(q.tree, "src/a.rs");
    const head = await q.head();

    await expect(joinQueue(q.repo, q.session, landing(["src/a.rs"], { target: { milestone: "M9", task: "x", add: true } }))).rejects.toThrow("no milestone 'M9'; known: M2");

    expect((await queueFile(q.repo).read()).tickets).toEqual([]);
    expect(await q.head()).toBe(head);
  });

  test("a landing with no milestone and task joins as before", async () => {
    const q = await ready();
    await edit(q.tree, "src/a.rs");

    expect((await joinQueue(q.repo, q.session, landing(["src/a.rs"]))).state).toBe("queued");
  });
});
