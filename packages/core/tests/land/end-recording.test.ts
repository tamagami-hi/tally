import { readFile } from "node:fs/promises";
import { describe, expect, test } from "vitest";
import { joinQueue, queueFile, type Ticket } from "../../src/land/queue.ts";
import { writeTicketFiles } from "../../src/land/ticket-files.ts";
import { advance } from "../../src/land/turn.ts";
import { ticketFiles } from "../../src/land/wait-script.ts";
import { Records } from "../../src/store/records.ts";
import { edit } from "../support/landing.ts";
import { landing, ready } from "../support/queue.ts";

const ENDED = new Date("2026-12-24T10:00:00.000Z");
const later = (seconds: number): Date => new Date(ENDED.getTime() + seconds * 1_000);

async function landedWithoutRecording() {
  const q = await ready();
  await new Records(q.repo).update((ledger) => ({ ledger: { ...ledger, milestones: [{ id: "M2", stage: "A", name: "reader", track: "data", weight: 1, tasks: [{ id: "5 the fix", track: "data", status: "planned", also: [] }] }] }, message: "planned" }));
  await edit(q.engine.tree, "src/e.rs");
  await joinQueue(q.repo, q.engine.session, landing(["src/e.rs"]));
  await advance(q.repo);
  await edit(q.tree, "src/a.rs");
  const ticket = await joinQueue(q.repo, q.session, landing(["src/a.rs"], { target: { milestone: "M2", task: "5 the fix" } }));
  await writeTicketFiles(q.repo);
  const set = (more: Partial<Ticket>) => queueFile(q.repo).update((queue) => ({ value: { tickets: queue.tickets.map((one) => (one.id === ticket.id ? { ...one, ...more } : one)) }, result: undefined }));
  const { turn: _turn, ...rest } = (await queueFile(q.repo).read()).tickets.find((one) => one.id === ticket.id)!;
  await queueFile(q.repo).update((queue) => ({ value: { tickets: queue.tickets.map((one) => (one.id === ticket.id ? { ...rest, state: "landed" as const, endedAt: ENDED.toISOString(), landed: { head: "abc1234", commits: ["abc1234"] } } : one)) }, result: undefined }));
  return { q, ticket, set, end: ticketFiles(q.tree, ticket.id).end };
}

const read = (path: string): Promise<string | undefined> => readFile(path, "utf8").catch(() => undefined);

describe("a landing's end and its recording", () => {
  test("no end is written between the landing and its recording, and the end written after carries the recording", async () => {
    const { q, set, end } = await landedWithoutRecording();

    await writeTicketFiles(q.repo, later(1));
    const between = await read(end);
    await set({ landed: { head: "abc1234", commits: ["abc1234"], recording: "M2 '5 the fix': landed at abc1234" } });
    await writeTicketFiles(q.repo, later(2));

    expect(between).toBeUndefined();
    expect(await read(end)).toBe("0\ntally: landed at abc1234: 1 commit\ntally: M2 '5 the fix': landed at abc1234\n");
  });

  test("a recording that failed is said in the end", async () => {
    const { q, set, end } = await landedWithoutRecording();
    const failed = "landed at abc1234, but recording M2 '5 the fix' failed: no milestone 'M2'; finish it with tally task land M2 '5 the fix' abc1234";

    await set({ landed: { head: "abc1234", commits: ["abc1234"], recording: failed } });
    await writeTicketFiles(q.repo, later(1));

    expect(await read(end)).toContain(`tally: ${failed}`);
  });

  test("a landing with no task waits for its recording too, which its commits' trailers make", async () => {
    const { q, set, end } = await landedWithoutRecording();
    await set({ target: undefined });

    await writeTicketFiles(q.repo, later(1));
    const between = await read(end);
    await set({ landed: { head: "abc1234", commits: ["abc1234"], recording: "M2 '5 the fix': landed at abc1234" } });
    await writeTicketFiles(q.repo, later(2));

    expect(between).toBeUndefined();
    expect(await read(end)).toBe("0\ntally: landed at abc1234: 1 commit\ntally: M2 '5 the fix': landed at abc1234\n");
  });

  test("a ticket landed thirty seconds ago with no recording still gets its end, as after a service that stopped in between", async () => {
    const { q, end } = await landedWithoutRecording();

    await writeTicketFiles(q.repo, later(10));
    const soon = await read(end);
    await writeTicketFiles(q.repo, later(31));

    expect(soon).toBeUndefined();
    expect(await read(end)).toBe("0\ntally: landed at abc1234: 1 commit\n");
  });
});
