import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import { Watcher } from "../src/watcher.ts";
import { joinQueue, queueFile } from "../../core/src/land/queue.ts";
import { ticketFiles } from "../../core/src/land/wait-script.ts";
import { landingLockPath } from "../../core/src/records/commit.ts";
import { openSession } from "../../core/src/state/sessions.ts";
import { cycling } from "../../core/tests/support/cycling.ts";
import { edit } from "../../core/tests/support/landing.ts";
import { holding, pendingClose } from "../../core/tests/support/pending.ts";
import { landing, ready } from "../../core/tests/support/queue.ts";

const PATIENCE = { timeout: 10_000, interval: 50 };

describe("the watcher's tick and the landing queue", () => {
  test("a tick whose housekeeping throws still moves a queued ticket to its turn and beats, and its failure names the problem", async () => {
    const q = await ready();
    await edit(q.tree, "src/a.rs");
    const ticket = await joinQueue(q.repo, q.session, landing(["src/a.rs"]));
    await writeFile(join(q.repo.stateDir, "sessions.json"), "{ not json");
    const watcher = new Watcher(q.repo, { intervalMs: 50, log: () => undefined });

    watcher.start();
    try {
      await vi.waitFor(async () => expect((await queueFile(q.repo).read()).tickets.find((one) => one.id === ticket.id)?.state).toBe("turn"), PATIENCE);
      await vi.waitFor(async () => expect(await readFile(ticketFiles(q.tree, ticket.id).alive, "utf8")).toMatch(/^\d{4}-/), PATIENCE);
      await vi.waitFor(() => expect(watcher.lastFailure).toMatch(/sessions\.json/), PATIENCE);
    } finally {
      await watcher.stop();
    }
  });

  test("a tick stopped by a close in progress still beats, and does not move the queue", async () => {
    const made = await cycling();
    const repo = await made.fresh();
    const tree = join(made.root, ".temp", "worktrees", "eng");
    const session = await openSession(repo, { worktree: tree, agent: "kiro" });
    await edit(tree, "src/e.rs");
    const ticket = await joinQueue(repo, session, landing(["src/e.rs"]));
    await pendingClose({ repo });
    const held = await holding(landingLockPath(repo));
    const watcher = new Watcher(repo, { intervalMs: 50, log: () => undefined });

    watcher.start();
    try {
      await vi.waitFor(async () => expect(await readFile(ticketFiles(tree, ticket.id).alive, "utf8")).toMatch(/^\d{4}-/), PATIENCE);
      expect((await queueFile(repo).read()).tickets.find((one) => one.id === ticket.id)?.state).toBe("queued");
      expect(watcher.lastFailure).toBeUndefined();
    } finally {
      await watcher.stop();
      await held.release();
    }
  });
});
