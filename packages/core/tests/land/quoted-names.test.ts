import { describe, expect, test } from "vitest";
import { joinQueue, ticketView } from "../../src/land/queue.ts";
import { landTrack } from "../../src/land/run.ts";
import { advance } from "../../src/land/turn.ts";
import { commitOn, edit, landingFixture } from "../support/landing.ts";
import { ready } from "../support/queue.ts";
import { sh } from "../support/repo.ts";

describe("a file whose name git would quote", () => {
  test("a landing whose commit changes docs/records/é.json is refused at its turn as a change to the records", async () => {
    const q = await ready();
    await commitOn(q.tree, "docs/records/é.json", "chore: a record by hand");
    const main = await q.main();

    const ticket = await joinQueue(q.repo, q.session, { files: [] });
    await advance(q.repo);

    const seen = await ticketView(q.repo, ticket.id);
    expect(seen.state).toBe("failed");
    expect(seen.problem).toContain("a landing may not change docs/records/ (docs/records/é.json); records change through the tools");
    expect(await q.main()).toBe(main);
  });

  test("a staged file the landing names is not taken for an unrelated staged file", async () => {
    const f = await landingFixture("true", null);
    await edit(f.tree, "src/é.rs");
    await sh(f.tree, ["add", "src/é.rs"]);

    const landed = await landTrack(f.repo, { track: "data", files: ["src/é.rs"], messageFile: f.message }, f.deps);

    expect(landed.commits).toHaveLength(1);
  });
});
