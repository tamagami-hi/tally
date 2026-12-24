import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import { Watcher } from "../src/watcher.ts";
import { joinQueue } from "../../core/src/land/queue.ts";
import { advance } from "../../core/src/land/turn.ts";
import { edit } from "../../core/tests/support/landing.ts";
import { landing, ready } from "../../core/tests/support/queue.ts";

const PATIENCE = { timeout: 10_000, interval: 25 };
const UNWRITABLE = /the files of landing ticket \w+ in .* could not be written/;

describe("a problem the watcher said once", () => {
  test("is held and said again when it clears and comes back", async () => {
    const q = await ready();
    await edit(q.engine.tree, "src/e.rs");
    await joinQueue(q.repo, q.engine.session, landing(["src/e.rs"]));
    await advance(q.repo);
    await edit(q.tree, "src/a.rs");
    await joinQueue(q.repo, q.session, landing(["src/a.rs"]));
    const folder = join(q.tree, ".temp", "tally", "landing");
    await mkdir(join(q.tree, ".temp", "tally"), { recursive: true });
    await writeFile(folder, "not a folder");
    const lines: string[] = [];
    const watcher = new Watcher(q.repo, { intervalMs: 25, holdMs: 1_500, log: (line) => lines.push(line) });

    watcher.start();
    try {
      await vi.waitFor(() => expect(watcher.lastFailure).toMatch(UNWRITABLE), PATIENCE);
      await rm(folder);
      await vi.waitFor(() => expect(watcher.lastFailure).toBeUndefined(), PATIENCE);
      await watcher.stop();
      await rm(folder, { recursive: true, force: true });
      await writeFile(folder, "not a folder");
      watcher.start();
      await vi.waitFor(() => expect(watcher.lastFailure).toMatch(UNWRITABLE), PATIENCE);
    } finally {
      await watcher.stop();
    }

    expect(lines.filter((line) => UNWRITABLE.test(line))).toHaveLength(2);
  });
});
