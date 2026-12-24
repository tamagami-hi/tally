import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { describe, expect, test } from "vitest";
import { joinQueue, ticketFiles, writeTicketFiles } from "@tally/core";
import { Watcher, fingerprint, snapshot } from "../src/watcher.ts";
import { advance } from "../../core/src/land/turn.ts";
import { edit } from "../../core/tests/support/landing.ts";
import { landing, ready } from "../../core/tests/support/queue.ts";

const UNTIL_MS = 10_000;

async function heard(path: string, other: string | undefined): Promise<string | undefined> {
  const until = Date.now() + UNTIL_MS;
  for (;;) {
    const beat = await readFile(path, "utf8").catch(() => undefined);
    if ((beat !== undefined && beat !== other) || Date.now() > until) return beat;
    await delay(50);
  }
}

async function behindAnother() {
  const q = await ready();
  await edit(q.engine.tree, "src/e.rs");
  await joinQueue(q.repo, q.engine.session, landing(["src/e.rs"]));
  await advance(q.repo);
  await edit(q.tree, "src/a.rs");
  const ticket = await joinQueue(q.repo, q.session, landing(["src/a.rs"]));
  return { ...q, ticket };
}

describe("the watcher and a ticket's files", () => {
  test("its tick writes them and beats, without a call", async () => {
    const q = await behindAnother();
    const files = ticketFiles(q.tree, q.ticket.id);
    const watcher = new Watcher(q.repo, { intervalMs: 50, log: () => undefined });
    watcher.start();
    const first = await heard(files.alive, undefined);
    const later = await heard(files.alive, first);
    await watcher.stop();

    expect((await readFile(files.state, "utf8")).startsWith("queued\n-\n")).toBe(true);
    expect(later).not.toBe(first);
  });

  test("do not stir the fingerprint the board watches, since git ignores .temp/", async () => {
    const q = await behindAnother();
    const before = await fingerprint(q.repo);

    await writeTicketFiles(q.repo);
    await writeTicketFiles(q.repo, new Date(Date.now() + 5_000));

    expect(await fingerprint(q.repo)).toBe(before);
  });

  test("the board's queue rows say what the one at its turn is running", async () => {
    const q = await behindAnother();

    const { state } = await snapshot(q.repo);

    expect(state.queue.map((row) => [row.track, row.state, row.running])).toEqual([["engine", "turn", expect.stringMatching(/^its script has not started, \d+ min$/)], ["data", "queued", undefined]]);
  });
});
