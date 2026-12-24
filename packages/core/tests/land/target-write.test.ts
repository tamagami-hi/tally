import { describe, expect, test } from "vitest";
import { joinQueue, queueFile } from "../../src/land/queue.ts";
import { openSession } from "../../src/state/sessions.ts";
import { Records, type Repo } from "../../src/store/records.ts";
import { commitOn } from "../support/landing.ts";
import { ready, type Queued } from "../support/queue.ts";
import { sh } from "../support/repo.ts";

async function planned(q: Queued): Promise<void> {
  await new Records(q.repo).update((ledger) => ({ ledger: { ...ledger, milestones: [{ id: "M2", stage: "A", name: "reader", track: "data+engine", weight: 1, tasks: [{ id: "5 the fix", track: "data", status: "planned", also: [] }, { id: "7 kid's", track: "kid", status: "planned", also: [] }] }] }, message: "planned" }));
}

const withKid = (q: Queued): Repo => ({ ...q.repo, config: { ...q.repo.config, tracks: [...q.repo.config.tracks, { name: "kid", worktree: ".temp/worktrees/kid", branch: "track/kid", parent: "engine" }] } });

describe("a landing whose target is a task its session may not write", () => {
  test("is refused at the join, before anything is queued or committed", async () => {
    const q = await ready();
    await planned(q);
    await commitOn(q.engine.tree, "src/e.rs", "feat: e");
    const head = await sh(q.engine.tree, ["rev-parse", "HEAD"]);

    const refused = joinQueue(q.repo, q.engine.session, { files: [], target: { milestone: "M2", task: "5 the fix" } });

    await expect(refused).rejects.toThrow(`session ${q.engine.session.id} is bound to track engine and may not write track data's records`);
    expect((await queueFile(q.repo).read()).tickets).toEqual([]);
    expect(await sh(q.engine.tree, ["rev-parse", "HEAD"])).toBe(head);
  });

  test("a parent's landing of its child's task joins, and so does the command line's landing, the operator's door", async () => {
    const q = await ready();
    await planned(q);
    const repo = withKid(q);
    await commitOn(q.engine.tree, "src/e.rs", "feat: e");

    const parent = await joinQueue(repo, q.engine.session, { files: [], target: { milestone: "M2", task: "7 kid's" } });
    const cli = await joinQueue(repo, await openSession(repo, { worktree: q.tree, agent: "other" }), { files: [], target: { milestone: "M2", task: "7 kid's" }, fromCommandLine: true });

    expect(parent.state).toBe("queued");
    expect(cli.state).toBe("queued");
  });
});
