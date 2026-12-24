import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { cancelTicket, joinQueue, queueFile, ticketView } from "../../src/land/queue.ts";
import { turnLogPath } from "../../src/land/running.ts";
import { writeTicketFiles } from "../../src/land/ticket-files.ts";
import { advance } from "../../src/land/turn.ts";
import { ticketFiles } from "../../src/land/wait-script.ts";
import { commitOn, edit } from "../support/landing.ts";
import { landing, ready } from "../support/queue.ts";

describe("the files the service writes for a ticket", () => {
  test("hold its state line, the turn's script and a beat, and the waiting script itself", async () => {
    const q = await ready();
    await edit(q.engine.tree, "src/e.rs");
    await joinQueue(q.repo, q.engine.session, landing(["src/e.rs"]));
    await advance(q.repo);
    await edit(q.tree, "src/a.rs");
    const ticket = await joinQueue(q.repo, q.session, landing(["src/a.rs"]));
    const files = ticketFiles(q.tree, ticket.id);

    expect(await writeTicketFiles(q.repo, new Date("2026-12-24T10:00:00.000Z"))).toEqual([]);

    const state = (await readFile(files.state, "utf8")).split("\n");
    expect(state.slice(0, 2)).toEqual(["queued", "-"]);
    expect(state[2]).toMatch(new RegExp(`^tally: ticket ${ticket.id} waits in the landing queue behind 1: engine \\(kiro\\) at its turn, its script has not started, \\d+ min$`));
    expect(await readFile(files.alive, "utf8")).toBe("2026-12-24T10:00:00.000Z");
    expect(await readFile(files.script, "utf8")).toMatch(/^#!\/bin\/sh\nset -u\n/);
  });

  test("leave the end there on the next tick when the service stopped after the ticket ended and before its end was written", async () => {
    const q = await ready();
    await edit(q.engine.tree, "src/e.rs");
    await joinQueue(q.repo, q.engine.session, landing(["src/e.rs"]));
    await advance(q.repo);
    await edit(q.tree, "src/a.rs");
    const ticket = await joinQueue(q.repo, q.session, landing(["src/a.rs"]));
    await writeTicketFiles(q.repo);
    await cancelTicket(q.repo, q.session, ticket.id);
    const files = ticketFiles(q.tree, ticket.id);
    const before = await readFile(files.end, "utf8").catch(() => undefined);

    await writeTicketFiles(q.repo);
    const once = await readFile(files.end, "utf8");
    await writeTicketFiles(q.repo);

    expect(before).toBeUndefined();
    expect(once).toBe("2\ntally: the landing was cancelled\n");
    expect(await readFile(files.end, "utf8")).toBe(once);
  });

  test("never fail the queue: a folder that cannot be written is said once as a problem, and the queue moves on", async () => {
    const q = await ready();
    await edit(q.tree, "src/a.rs");
    const ticket = await joinQueue(q.repo, q.session, landing(["src/a.rs"]));
    await mkdir(join(q.tree, ".temp", "tally"), { recursive: true });
    await rm(join(q.tree, ".temp", "tally", "landing"), { recursive: true, force: true });
    await writeFile(join(q.tree, ".temp", "tally", "landing"), "not a folder");

    const problems = await writeTicketFiles(q.repo);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(new RegExp(`^the files of landing ticket ${ticket.id} in ${q.tree} could not be written: `));
    await rm(join(q.tree, ".temp", "tally", "landing"));
    await advance(q.repo);
    expect((await ticketView(q.repo, ticket.id)).state).toBe("turn");
  });

  test("are skipped for a ticket whose worktree is gone", async () => {
    const q = await ready();
    await edit(q.tree, "src/a.rs");
    await joinQueue(q.repo, q.session, landing(["src/a.rs"]));
    await queueFile(q.repo).update((queue) => ({ value: { tickets: queue.tickets.map((one) => ({ ...one, worktree: join(q.root, "gone") })) }, result: undefined }));

    expect(await writeTicketFiles(q.repo)).toEqual([]);
  });
});

describe("what the one at its turn is running", () => {
  test("names the commit, the last check its log names and the minutes, for land_start, land_wait and the waiting script", async () => {
    const q = await ready();
    await commitOn(q.engine.tree, "src/e1.rs", "feat: one");
    await commitOn(q.engine.tree, "src/e2.rs", "feat: two");
    const ahead = await joinQueue(q.repo, q.engine.session, { files: [] });
    const at = new Date();
    await advance(q.repo, at);
    const turn = (await queueFile(q.repo).read()).tickets.find((one) => one.id === ahead.id)?.turn;
    await mkdir(`${turn!.result}.tmp`, { recursive: true });
    await writeFile(`${turn!.result}.tmp/commits`, `${turn!.commits[0]} 0\n`);
    await writeFile(`${turn!.result}.beat`, "");
    await mkdir(join(turnLogPath(q.repo, "engine", turn!.name), ".."), { recursive: true });
    await writeFile(turnLogPath(q.repo, "engine", turn!.name), "== one\n-- check web\nok\n== two\n-- check api\nrunning\n");
    await edit(q.tree, "src/a.rs");
    const ticket = await joinQueue(q.repo, q.session, landing(["src/a.rs"]));

    const view = await ticketView(q.repo, ticket.id, false, new Date(at.getTime() + 6 * 60_000 + 1_000));

    expect(view.ahead).toEqual([{ track: "engine", agent: "kiro", state: "turn", since: turn!.startedAt, running: "commit 2 of 2, check api, 6 min" }]);
  });
});

describe("the ticket's run", () => {
  test("is the waiting script at queued and at turn where the queue moves by itself, and only the turn's script elsewhere", async () => {
    const q = await ready();
    await edit(q.engine.tree, "src/e.rs");
    const ahead = await joinQueue(q.repo, q.engine.session, landing(["src/e.rs"]));
    await advance(q.repo);
    await edit(q.tree, "src/a.rs");
    const ticket = await joinQueue(q.repo, q.session, landing(["src/a.rs"]));
    await writeTicketFiles(q.repo);
    const turn = (await queueFile(q.repo).read()).tickets.find((one) => one.id === ahead.id)?.turn;

    expect((await ticketView(q.repo, ticket.id, true)).run).toBe(`sh ${ticketFiles(q.tree, ticket.id).script}`);
    expect((await ticketView(q.repo, ticket.id, false)).run).toBeUndefined();
    expect((await ticketView(q.repo, ahead.id, true)).run).toBe(`sh ${ticketFiles(q.engine.tree, ahead.id).script}`);
    expect((await ticketView(q.repo, ahead.id, false)).run).toBe(`sh ${turn!.script}`);
  });
});
