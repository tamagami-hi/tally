import { setTimeout as delay } from "node:timers/promises";
import { describe, expect, test } from "vitest";
import { cancelTicket, joinQueue, ticketView } from "../../src/land/queue.ts";
import { writeTicketFiles } from "../../src/land/ticket-files.ts";
import { advance } from "../../src/land/turn.ts";
import { ticketFiles } from "../../src/land/wait-script.ts";
import { edit } from "../support/landing.ts";
import { landing, ready, runHead } from "../support/queue.ts";
import { sh } from "../support/repo.ts";
import { running, ticking } from "../support/ticking.ts";

const SLOW = 30_000;

describe("a landing in one command", () => {
  test("a ticket behind another is landed by its waiting script alone, with no land_wait call, and the script exits 0", async () => {
    const q = await ready();
    await edit(q.engine.tree, "src/e.rs");
    await joinQueue(q.repo, q.engine.session, landing(["src/e.rs"]));
    await advance(q.repo);
    await edit(q.tree, "src/a.rs");
    const ticket = await joinQueue(q.repo, q.session, landing(["src/a.rs"]));
    await writeTicketFiles(q.repo);
    const view = await ticketView(q.repo, ticket.id, true);
    const stop = ticking(q.repo);

    const waiting = running(view.run ?? "false");
    await delay(1500);
    expect(await runHead(q.repo)).toBe(0);
    const ran = await waiting;
    await stop();

    expect(view.state).toBe("queued");
    expect(view.run).toBe(`sh ${ticketFiles(q.tree, ticket.id).script}`);
    expect(ran.code, ran.err).toBe(0);
    expect(ran.out).toContain(`tally: ticket ${ticket.id} waits in the landing queue behind 1: engine (kiro) at its turn`);
    expect(ran.out).toMatch(/tally: landed at [0-9a-f]{7}: 1 commit\n$/);
    expect((await ticketView(q.repo, ticket.id)).state).toBe("landed");
    expect(await sh(q.root, ["log", "-1", "--format=%s", "main"])).toBe("feat(data): the task");
  }, SLOW);

  test("a failing check exits 1 and prints the log's path", async () => {
    const q = await ready("exit 5");
    await edit(q.tree, "src/a.rs");
    const ticket = await joinQueue(q.repo, q.session, landing(["src/a.rs"]));
    await advance(q.repo);
    await writeTicketFiles(q.repo);
    const stop = ticking(q.repo);

    const ran = await running(`sh ${ticketFiles(q.tree, ticket.id).script}`);
    await stop();

    expect(ran.code).toBe(1);
    expect(ran.out).toMatch(/tally: the landing failed: [0-9a-f]{7} failed its checks \(exit 5\); the log is \S+\.log/);
  }, SLOW);

  test("a cancel exits 2", async () => {
    const q = await ready();
    await edit(q.engine.tree, "src/e.rs");
    await joinQueue(q.repo, q.engine.session, landing(["src/e.rs"]));
    await advance(q.repo);
    await edit(q.tree, "src/a.rs");
    const ticket = await joinQueue(q.repo, q.session, landing(["src/a.rs"]));
    await writeTicketFiles(q.repo);
    const stop = ticking(q.repo);

    const waiting = running(`sh ${ticketFiles(q.tree, ticket.id).script}`);
    await delay(1500);
    await cancelTicket(q.repo, q.session, ticket.id);
    const ran = await waiting;
    await stop();

    expect(ran.code).toBe(2);
    expect(ran.out).toMatch(/tally: the landing was cancelled\n$/);
  }, SLOW);

  test("a turn prepared again because main moved is run again, and lands", async () => {
    const q = await ready();
    await edit(q.tree, "src/a.rs");
    const ticket = await joinQueue(q.repo, q.session, landing(["src/a.rs"]));
    await advance(q.repo);
    await writeTicketFiles(q.repo);
    await edit(q.root, "other.txt");
    await sh(q.root, ["add", "other.txt"]);
    await sh(q.root, ["commit", "-q", "-m", "chore: main moves"]);
    const stop = ticking(q.repo);

    const ran = await running(`sh ${ticketFiles(q.tree, ticket.id).script}`);
    await stop();

    expect(ran.code, ran.err).toBe(0);
    expect(ran.out).toContain("main moved while the checks ran, so the turn was prepared again");
    expect(await q.runs()).toHaveLength(2);
  }, SLOW);

  test("two copies of the script run one set of checks, and both end as the landing did", async () => {
    const q = await ready();
    await edit(q.tree, "src/a.rs");
    const ticket = await joinQueue(q.repo, q.session, landing(["src/a.rs"]));
    await advance(q.repo);
    await writeTicketFiles(q.repo);
    const stop = ticking(q.repo);
    const command = `sh ${ticketFiles(q.tree, ticket.id).script}`;

    const [first, second] = await Promise.all([running(command), running(command)]);
    await stop();

    expect([first.code, second.code]).toEqual([0, 0]);
    expect(await q.runs()).toHaveLength(1);
  }, SLOW);
});
