import { mkdir, writeFile } from "node:fs/promises";
import { describe, expect, test } from "vitest";
import { fingerprint } from "../src/watcher.ts";
import { joinQueue, queueFile } from "../../core/src/land/queue.ts";
import { advance } from "../../core/src/land/turn.ts";
import { commitOn } from "../../core/tests/support/landing.ts";
import { ready } from "../../core/tests/support/queue.ts";

describe("the fingerprint while a ticket has its turn", () => {
  test("changes when the turn's script starts and when a commit finishes, and not between two reads of one minute with nothing new", async () => {
    const q = await ready();
    await commitOn(q.tree, "src/a.rs", "feat: a");
    await commitOn(q.tree, "src/b.rs", "feat: b");
    const ticket = await joinQueue(q.repo, q.session, { files: [] });
    await advance(q.repo);
    const turn = (await queueFile(q.repo).read()).tickets.find((one) => one.id === ticket.id)?.turn;
    const at = new Date(Date.parse(turn!.startedAt) + 1_000);

    const first = await fingerprint(q.repo, at);
    const again = await fingerprint(q.repo, at);
    await writeFile(`${turn!.result}.beat`, "");
    const started = await fingerprint(q.repo, at);
    await mkdir(`${turn!.result}.tmp`, { recursive: true });
    await writeFile(`${turn!.result}.tmp/commits`, `${turn!.commits[0]} 0\n`);
    const finished = await fingerprint(q.repo, at);
    const aMinuteOn = await fingerprint(q.repo, new Date(at.getTime() + 60_000));

    expect(again).toBe(first);
    expect(started).not.toBe(first);
    expect(finished).not.toBe(started);
    expect(aMinuteOn).not.toBe(finished);
  });
});
