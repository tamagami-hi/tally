import { describe, expect, test } from "vitest";
import { joinQueue, queueFile } from "../../src/land/queue.ts";
import { landTrack } from "../../src/land/run.ts";
import { advance } from "../../src/land/turn.ts";
import { Records } from "../../src/store/records.ts";
import { claimTask } from "../../src/state/claims.ts";
import { edit } from "../support/landing.ts";
import { pickUpCommits } from "../../src/land/pickup.ts";
import { ready, runHead, type Queued } from "../support/queue.ts";
import { sh } from "../support/repo.ts";

const GUARD = "a task is landed by its own track's landing or by an operator session: land it there, or take the trailer out";

async function planned(q: Queued): Promise<void> {
  await new Records(q.repo).update((ledger) => ({ ledger: { ...ledger, milestones: [{ id: "M2", stage: "A", name: "reader", track: "data+engine", weight: 1, tasks: [{ id: "5 the fix", track: "data", status: "planned", also: [] }, { id: "6 web", track: "engine", status: "planned", also: [] }] }] }, message: "planned" }));
}

async function named(tree: string, file: string, subject: string, trailer?: string): Promise<string> {
  await edit(tree, file);
  await sh(tree, ["add", "--", file]);
  await sh(tree, ["commit", "-q", "-m", subject, ...(trailer === undefined ? [] : ["-m", trailer])]);
  return sh(tree, ["rev-parse", "--short=7", "HEAD"]);
}

const tickets = async (q: Queued) => (await queueFile(q.repo).read()).tickets;

describe("a landing with no task, and a trailer that names another track's task", () => {
  test("is refused at the join, naming the commit, the task and its track, and no ticket is made", async () => {
    const q = await ready();
    await planned(q);
    const other = await named(q.engine.tree, "src/e.rs", "feat: e", "Task: M2:5 the fix");

    const refused = joinQueue(q.repo, q.engine.session, { files: [] });

    await expect(refused).rejects.toThrow(`engine's landing may not record what its commits name: ${other} 'feat: e' names M2:5 the fix, a task of track data; ${GUARD}`);
    expect(await tickets(q)).toEqual([]);
  });

  test("is refused at the join for the new commit's message too, and a trailer naming the track's own task joins", async () => {
    const q = await ready();
    await planned(q);
    await named(q.engine.tree, "src/e.rs", "feat: e", "Task: M2:6 web");
    await edit(q.engine.tree, "src/f.rs");

    await expect(joinQueue(q.repo, q.engine.session, { files: ["src/f.rs"], message: "feat: f\n\nTask: M2:5 the fix\n" })).rejects.toThrow("the new commit 'feat: f' names M2:5 the fix, a task of track data");
    expect(await joinQueue(q.repo, q.engine.session, { files: [] })).toMatchObject({ state: "queued" });
  });

  test("is refused at the turn for a commit made after the join, and main does not move", async () => {
    const q = await ready();
    await planned(q);
    await named(q.engine.tree, "src/e.rs", "feat: e", "Task: M2:6 web");
    const ticket = await joinQueue(q.repo, q.engine.session, { files: [] });
    const late = await named(q.engine.tree, "src/g.rs", "feat: g", "Task: M2:5 the fix");
    const main = await q.main();

    await advance(q.repo);

    const failed = (await tickets(q)).find((one) => one.id === ticket.id);
    expect(failed?.state).toBe("failed");
    expect(failed?.problem).toContain(`${late} 'feat: g' names M2:5 the fix, a task of track data`);
    expect(await q.main()).toBe(main);
  });

  test("is refused by the direct landing, with a target of its own or none", async () => {
    const q = await ready();
    await planned(q);
    await named(q.engine.tree, "src/e.rs", "feat: e", "Task: M2:5 the fix");
    const deps = { runTests: async () => undefined, log: () => undefined };

    await expect(landTrack(q.repo, { track: "engine", files: [] }, deps)).rejects.toThrow("names M2:5 the fix, a task of track data");
    await expect(landTrack(q.repo, { track: "engine", files: [], withTarget: true }, deps)).rejects.toThrow("names M2:5 the fix, a task of track data");
  });

  test("a task of the main track is judged by the same rule as task_land", async () => {
    const q = await ready();
    await new Records(q.repo).update((ledger) => ({ ledger: { ...ledger, milestones: [{ id: "M2", stage: "A", name: "reader", track: "main", weight: 1, tasks: [{ id: "7 main's", track: "main", status: "planned", also: [] }] }] }, message: "planned" }));
    await named(q.engine.tree, "src/e.rs", "feat: e", "Task: M2:7 main's");

    await expect(joinQueue(q.repo, q.engine.session, { files: [] })).rejects.toThrow("names M2:7 main's, a task of track main");
  });
});

describe("a landing with a target of its own, and a trailer that names another track's task", () => {
  test("is refused at the join and at the turn, as a landing with none is", async () => {
    const q = await ready();
    await planned(q);
    const other = await named(q.engine.tree, "src/e.rs", "feat: e", "Task: M2:5 the fix");
    const own = { milestone: "M2", task: "6 web" };

    await expect(joinQueue(q.repo, q.engine.session, { files: [], target: own })).rejects.toThrow(`${other} 'feat: e' names M2:5 the fix, a task of track data`);
    await sh(q.engine.tree, ["reset", "-q", "--hard", "HEAD~1"]);
    await named(q.engine.tree, "src/f.rs", "feat: f", "Task: M2:6 web");
    const ticket = await joinQueue(q.repo, q.engine.session, { files: [], target: own });
    const late = await named(q.engine.tree, "src/g.rs", "feat: g", "Task: M2:5 the fix");
    await advance(q.repo);

    const failed = (await tickets(q)).find((one) => one.id === ticket.id);
    expect(failed?.state).toBe("failed");
    expect(failed?.problem).toContain(`${late} 'feat: g' names M2:5 the fix, a task of track data`);
  });

  test("lands as before when its commits name only its own tasks, or nothing", async () => {
    const q = await ready();
    await planned(q);
    await named(q.engine.tree, "src/e.rs", "feat: e", "Task: M2:6 web");
    await named(q.engine.tree, "src/f.rs", "feat: f");

    expect(await joinQueue(q.repo, q.engine.session, { files: [], target: { milestone: "M2", task: "6 web" } })).toMatchObject({ state: "queued" });
  });

  test("after a recording that fails, the pickup records nothing the track may not write, since such a commit never lands", async () => {
    const q = await ready();
    await planned(q);
    await named(q.engine.tree, "src/e.rs", "feat: e", "Task: M2:5 the fix");
    const joined = await joinQueue(q.repo, q.engine.session, { files: [], target: { milestone: "M2", task: "6 web" } }).catch((error: unknown) => error);
    if (!(joined instanceof Error)) {
      await new Records(q.repo).update((ledger) => ({ ledger: { ...ledger, milestones: ledger.milestones.map((one) => ({ ...one, tasks: one.tasks.filter((task) => task.id !== "6 web") })) }, message: "6 web removed" }));
      await advance(q.repo);
      expect(await runHead(q.repo)).toBe(0);
      await advance(q.repo);
    }

    await pickUpCommits(q.repo, new Date(Date.now() + 31_000));

    const fix = (await new Records(q.repo).readLedger()).milestones[0]?.tasks.find((task) => task.id === "5 the fix");
    expect(fix?.status).toBe("planned");
  });
});

describe("a trailer that names a task of no track", () => {
  async function nobodys(q: Queued): Promise<void> {
    await new Records(q.repo).update((ledger) => ({ ledger: { ...ledger, milestones: [{ id: "M2", stage: "A", name: "reader", track: "engine", weight: 1, tasks: [{ id: "6 web", track: "engine", status: "planned", also: [] }, { id: "8 nobody's", track: "-", status: "planned", also: [] }] }] }, message: "planned" }));
  }

  test("is refused at the join, with a target or without, as task_claim refuses the same session the task", async () => {
    const q = await ready();
    await nobodys(q);
    const commit = await named(q.engine.tree, "src/e.rs", "feat: e", "Task: M2:8 nobody's");
    const said = `${commit} 'feat: e' names M2:8 nobody's, a task of no track, which an operator session lands`;

    await expect(joinQueue(q.repo, q.engine.session, { files: [] })).rejects.toThrow(said);
    await expect(joinQueue(q.repo, q.engine.session, { files: [], target: { milestone: "M2", task: "6 web" } })).rejects.toThrow(said);
    await expect(claimTask(q.repo, q.engine.session, await new Records(q.repo).readLedger(), "M2", "8 nobody's")).rejects.toThrow("may not write track -'s records");
    expect(await tickets(q)).toEqual([]);
  });
});

