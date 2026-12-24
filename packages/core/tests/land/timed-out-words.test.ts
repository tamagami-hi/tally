import { describe, expect, test } from "vitest";
import { joinQueue, ticketView } from "../../src/land/queue.ts";
import { advance } from "../../src/land/turn.ts";
import { edit } from "../support/landing.ts";
import { landing, ready } from "../support/queue.ts";

const MINUTE = 60_000;
const NOT_STARTED = "its turn timed out: the script was not started within 2 minutes";
const RUN_IT = "; run the ticket's run when you join the queue, and it starts at the turn";

async function notStarted(moving: boolean): Promise<string | undefined> {
  const q = await ready();
  await edit(q.tree, "src/a.rs");
  const ticket = await joinQueue(q.repo, q.session, landing(["src/a.rs"]));
  await advance(q.repo, new Date(), moving);
  await advance(q.repo, new Date(Date.now() + 3 * MINUTE), moving);
  return (await ticketView(q.repo, ticket.id)).problem;
}

describe("a turn whose script was never started", () => {
  test("where the queue moves by itself, says to run the ticket's run when joining the queue", async () => {
    expect((await notStarted(true))?.startsWith(`${NOT_STARTED}${RUN_IT};`)).toBe(true);
  });

  test("where it does not, as on the server over stdio, says what 0.12.1 said", async () => {
    const problem = await notStarted(false);

    expect(problem?.startsWith(`${NOT_STARTED};`)).toBe(true);
    expect(problem).not.toContain("run the ticket's run");
  });
});
