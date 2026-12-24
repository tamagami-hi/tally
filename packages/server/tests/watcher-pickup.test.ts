import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import { Records, TallyError, findMilestone, findTask, pickUpCommits, plan, type PickedUp, type Repo } from "@tally/core";
import { PICKUP_PAUSE_MS, Watcher } from "../src/watcher.ts";
import { joinQueue, queueFile } from "../../core/src/land/queue.ts";
import { ticketFiles } from "../../core/src/land/wait-script.ts";
import { edit } from "../../core/tests/support/landing.ts";
import { landing, ready } from "../../core/tests/support/queue.ts";
import { sh } from "../../core/tests/support/repo.ts";
import { makeTracked } from "../../core/tests/support/tracked.ts";

const PATIENCE = { timeout: 10_000, interval: 25 };
const NOTHING: PickedUp = { recorded: [], commit: null, left: 0, more: false, problems: [] };

async function named(root: string, subject: string, trailer: string): Promise<string> {
  await sh(root, ["commit", "-q", "--allow-empty", "-m", subject, "-m", trailer]);
  return sh(root, ["rev-parse", "--short=7", "HEAD"]);
}

const counting = (answer: () => Promise<PickedUp>) => {
  const calls: number[] = [];
  return { calls, pickUp: async (_repo: Repo) => { calls.push(calls.length + 1); return answer(); } };
};

describe("the tick picks up the commits that name their task", () => {
  test("a commit on main that names a planned task is recorded with no call", async () => {
    const tracked = await makeTracked();
    const commit = await named(tracked.root, "feat: manifest", "Task: B2:4 manifest");
    const watcher = new Watcher(tracked.repo, { intervalMs: 25, log: () => undefined });

    watcher.start();
    try {
      await vi.waitFor(async () => expect(findTask(findMilestone(await new Records(tracked.repo).readLedger(), "B2"), "4 manifest")).toMatchObject({ status: "landed", commit }), PATIENCE);
    } finally {
      await watcher.stop();
    }
  });

  test("it runs on the first tick and then only when main moves", async () => {
    const tracked = await makeTracked();
    const { calls, pickUp } = counting(async () => NOTHING);
    const ticks: number[] = [];
    const watcher = new Watcher(tracked.repo, { intervalMs: 25, log: () => undefined, pickUp, now: () => { ticks.push(1); return Date.now(); } });

    watcher.start();
    try {
      await vi.waitFor(() => expect(calls.length).toBe(1), PATIENCE);
      const seen = ticks.length;
      await vi.waitFor(() => expect(ticks.length).toBeGreaterThan(seen + 10), PATIENCE);
      expect(calls.length).toBe(1);
      await sh(tracked.root, ["commit", "-q", "--allow-empty", "-m", "feat: main moves"]);
      await vi.waitFor(() => expect(calls.length).toBe(2), PATIENCE);
    } finally {
      await watcher.stop();
    }
  });

  test("a pickup that fails is held once among the problems, not tried two seconds later, and tried again after the pause or when main moves", async () => {
    const tracked = await makeTracked();
    let clock = Date.parse("2026-12-24T10:00:00.000Z");
    const { calls, pickUp } = counting(async () => { throw new TallyError("the ledger could not be written"); });
    const lines: string[] = [];
    const ticks: number[] = [];
    const watcher = new Watcher(tracked.repo, { intervalMs: 25, log: (line) => lines.push(line), pickUp, now: () => { ticks.push(1); return clock; } });

    watcher.start();
    try {
      await vi.waitFor(() => expect(watcher.lastFailure).toMatch(/the commits' Task trailers were not picked up: the ledger could not be written; tried again when main moves or in 5 minutes/), PATIENCE);
      clock += 2 * 60_000;
      const seen = ticks.length;
      await vi.waitFor(() => expect(ticks.length).toBeGreaterThan(seen + 10), PATIENCE);
      expect(calls.length).toBe(1);
      clock += PICKUP_PAUSE_MS;
      await vi.waitFor(() => expect(calls.length).toBe(2), PATIENCE);
      await sh(tracked.root, ["commit", "-q", "--allow-empty", "-m", "feat: main moves"]);
      await vi.waitFor(() => expect(calls.length).toBe(3), PATIENCE);
    } finally {
      await watcher.stop();
    }

    expect(lines.filter((line) => line.includes("were not picked up")), lines.join("\n")).toHaveLength(1);
    expect(PICKUP_PAUSE_MS).toBe(5 * 60_000);
  });

  test("a pickup cut at its most goes on at the next tick, but one cut with a problem waits like a failure", async () => {
    const tracked = await makeTracked();
    const going = counting(async () => ({ ...NOTHING, recorded: ["one"], more: true }));
    const stuck = counting(async () => ({ ...NOTHING, more: true, problems: ["the ledger could not be written"] }));
    const ticks: number[] = [];
    const now = () => { ticks.push(1); return Date.now(); };
    const moving = new Watcher(tracked.repo, { intervalMs: 25, log: () => undefined, pickUp: going.pickUp });
    const waiting = new Watcher(tracked.repo, { intervalMs: 25, log: () => undefined, pickUp: stuck.pickUp, now });

    moving.start();
    waiting.start();
    try {
      await vi.waitFor(() => expect(going.calls.length).toBeGreaterThan(3), PATIENCE);
      const seen = ticks.length;
      await vi.waitFor(() => expect(ticks.length).toBeGreaterThan(seen + 10), PATIENCE);
      expect(stuck.calls.length).toBe(1);
      expect(waiting.lastFailure).toMatch(/were not picked up: the ledger could not be written/);
    } finally {
      await moving.stop();
      await waiting.stop();
    }
  });

  test("a commit that names a task not planned yet is recorded on the tick after the task is planned, main not having moved", async () => {
    const tracked = await makeTracked();
    const commit = await named(tracked.root, "feat: later", "Task: B2:8 later");
    const head = await sh(tracked.root, ["rev-parse", "HEAD"]);
    const runs: PickedUp[] = [];
    const watcher = new Watcher(tracked.repo, { intervalMs: 25, log: () => undefined, pickUp: async (repo) => { const done = await pickUpCommits(repo); runs.push(done); return done; } });

    watcher.start();
    try {
      await vi.waitFor(() => expect(runs.length).toBe(1), PATIENCE);
      expect(runs[0]?.left).toBe(1);
      await new Records(tracked.repo).update((ledger) => plan(ledger, { milestone: "B2", track: "data", tasks: ["8 later"] }));
      await vi.waitFor(async () => expect(findTask(findMilestone(await new Records(tracked.repo).readLedger(), "B2"), "8 later")).toMatchObject({ status: "landed", commit }), PATIENCE);
      expect(await sh(tracked.root, ["rev-parse", "HEAD"])).toBe(head);
    } finally {
      await watcher.stop();
    }
  });

  test("a ledger change made while the pickup runs brings one more run", async () => {
    const tracked = await makeTracked();
    const commit = await named(tracked.root, "feat: later", "Task: B2:8 later");
    const runs: PickedUp[] = [];
    const pickUp = async (repo: Repo): Promise<PickedUp> => {
      const done = await pickUpCommits(repo);
      if (runs.length === 0) await new Records(repo).update((ledger) => plan(ledger, { milestone: "B2", track: "data", tasks: ["8 later"] }));
      runs.push(done);
      return done;
    };
    const watcher = new Watcher(tracked.repo, { intervalMs: 25, log: () => undefined, pickUp });

    watcher.start();
    try {
      await vi.waitFor(async () => expect(findTask(findMilestone(await new Records(tracked.repo).readLedger(), "B2"), "8 later")).toMatchObject({ status: "landed", commit }), PATIENCE);
      await vi.waitFor(() => expect(runs.length).toBe(2), PATIENCE);
    } finally {
      await watcher.stop();
    }
  });

  test("a pickup that changes the ledger itself and leaves something runs once more, then rests", async () => {
    const tracked = await makeTracked();
    await named(tracked.root, "feat: one", "Task: B2:4 manifest");
    await named(tracked.root, "feat: nowhere", "Task: B2:9 nowhere");
    const runs: PickedUp[] = [];
    const ticks: number[] = [];
    const watcher = new Watcher(tracked.repo, { intervalMs: 25, log: () => undefined, now: () => { ticks.push(1); return Date.now(); }, pickUp: async (repo) => { const done = await pickUpCommits(repo); runs.push(done); return done; } });

    watcher.start();
    try {
      await vi.waitFor(() => expect(runs.length).toBe(2), PATIENCE);
      const seen = ticks.length;
      await vi.waitFor(() => expect(ticks.length).toBeGreaterThan(seen + 10), PATIENCE);
      expect(runs.map((one) => [one.recorded.length, one.left])).toEqual([[1, 1], [0, 1]]);
    } finally {
      await watcher.stop();
    }
  });

  test("the pickup's line goes on the tick after a broken ledger is mended, not five minutes later", async () => {
    const tracked = await makeTracked();
    const ledger = join(tracked.repo.recordsDir, "ledger.json");
    const good = await readFile(ledger, "utf8");
    await named(tracked.root, "feat: one", "Task: B2:4 manifest");
    await writeFile(ledger, "{ not json");
    const watcher = new Watcher(tracked.repo, { intervalMs: 25, log: () => undefined });

    watcher.start();
    try {
      await vi.waitFor(() => expect(watcher.lastFailure).toMatch(/were not picked up/), PATIENCE);
      await writeFile(ledger, good);
      await vi.waitFor(() => expect(watcher.lastFailure).toBeUndefined(), PATIENCE);
      expect(findTask(findMilestone(await new Records(tracked.repo).readLedger(), "B2"), "4 manifest")).toMatchObject({ status: "landed" });
    } finally {
      await watcher.stop();
    }
  });

  test("a pickup that throws does not stop the queue, the beat or the board", async () => {
    const q = await ready();
    await edit(q.tree, "src/a.rs");
    const ticket = await joinQueue(q.repo, q.session, landing(["src/a.rs"]));
    const { pickUp } = counting(async () => { throw new Error("broken"); });
    const watcher = new Watcher(q.repo, { intervalMs: 25, log: () => undefined, pickUp });
    const seen: string[] = [];
    watcher.subscribe((snap) => seen.push(snap.takenAt));

    watcher.start();
    try {
      await vi.waitFor(async () => expect((await queueFile(q.repo).read()).tickets.find((one) => one.id === ticket.id)?.state).toBe("turn"), PATIENCE);
      await vi.waitFor(async () => expect(await readFile(ticketFiles(q.tree, ticket.id).alive, "utf8")).toMatch(/^\d{4}-/), PATIENCE);
      await vi.waitFor(() => expect(seen.length).toBeGreaterThan(0), PATIENCE);
    } finally {
      await watcher.stop();
    }
  });
});
