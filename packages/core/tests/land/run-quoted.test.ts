import { describe, expect, test } from "vitest";
import { joinQueue, ticketView } from "../../src/land/queue.ts";
import { writeTicketFiles } from "../../src/land/ticket-files.ts";
import { advance } from "../../src/land/turn.ts";
import { edit } from "../support/landing.ts";
import { landing, ready, runCommand } from "../support/queue.ts";
import { sh } from "../support/repo.ts";
import { running, ticking } from "../support/ticking.ts";

const SPACED = "tally repo with a space ";

describe("a repository under a folder with a space in its name", () => {
  test("lands through the turn's run, which is quoted", async () => {
    const q = await ready("true", SPACED);
    await edit(q.tree, "src/a.rs");
    const ticket = await joinQueue(q.repo, q.session, landing(["src/a.rs"]));
    await advance(q.repo);

    const { run } = await ticketView(q.repo, ticket.id);
    expect(await runCommand(run ?? "false")).toBe(0);
    await advance(q.repo);

    expect(q.root).toContain(" ");
    expect((await ticketView(q.repo, ticket.id)).state).toBe("landed");
    expect(await sh(q.root, ["log", "-1", "--format=%s", "main"])).toBe("feat(data): the task");
  });

  test("lands through the waiting script's run, which is quoted", async () => {
    const q = await ready("true", SPACED);
    await edit(q.tree, "src/a.rs");
    const ticket = await joinQueue(q.repo, q.session, landing(["src/a.rs"]));
    await advance(q.repo);
    await writeTicketFiles(q.repo);
    const stop = ticking(q.repo);

    const ran = await running((await ticketView(q.repo, ticket.id, true)).run ?? "false");
    await stop();

    expect(ran.code, ran.err).toBe(0);
    expect((await ticketView(q.repo, ticket.id)).state).toBe("landed");
  }, 30_000);
});
