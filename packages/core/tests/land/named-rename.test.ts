import { describe, expect, test } from "vitest";
import { joinQueue, ticketView } from "../../src/land/queue.ts";
import { landTrack } from "../../src/land/run.ts";
import { advance } from "../../src/land/turn.ts";
import { edit, landingFixture } from "../support/landing.ts";
import { landing, ready, runHead } from "../support/queue.ts";
import { sh } from "../support/repo.ts";

const RENAMED = "feat(data): the task\n\nR100\tsrc/lib.rs\tsrc/core.rs";
const NOTHING_HOLDS = "the landing names src/gone.rs, which neither the worktree, the index nor the branch's head holds";

const lastOnMain = (root: string): Promise<string> => sh(root, ["show", "-M", "--name-status", "--format=%s", "main"]);

describe("a landing that names both sides of a git mv", () => {
  test("lands one commit that renames, through the queue", async () => {
    const q = await ready();
    await sh(q.tree, ["mv", "src/lib.rs", "src/core.rs"]);

    const ticket = await joinQueue(q.repo, q.session, landing(["src/lib.rs", "src/core.rs"]));
    await advance(q.repo);
    expect((await ticketView(q.repo, ticket.id)).problem).toBeUndefined();
    expect(await runHead(q.repo)).toBe(0);
    await advance(q.repo);

    expect((await ticketView(q.repo, ticket.id)).state).toBe("landed");
    expect(await lastOnMain(q.root)).toBe(RENAMED);
  });

  test("lands one commit that renames, in the direct landing's clean checkout", async () => {
    const f = await landingFixture("true");
    await sh(f.tree, ["mv", "src/lib.rs", "src/core.rs"]);

    await landTrack(f.repo, { track: "data", files: ["src/lib.rs", "src/core.rs"], messageFile: f.message }, f.deps);

    expect(await lastOnMain(f.root)).toBe(RENAMED);
  });

  test("lands one commit that renames, in the direct landing's worktree", async () => {
    const f = await landingFixture("true", null);
    await sh(f.tree, ["mv", "src/lib.rs", "src/core.rs"]);

    await landTrack(f.repo, { track: "data", files: ["src/lib.rs", "src/core.rs"], messageFile: f.message }, f.deps);

    expect(await lastOnMain(f.root)).toBe(RENAMED);
  });
});

describe("a named path that nothing holds", () => {
  test("fails the turn by name, and the other named file stays as it was", async () => {
    const q = await ready();
    await edit(q.tree, "src/a.rs");

    const ticket = await joinQueue(q.repo, q.session, landing(["src/a.rs", "src/gone.rs"]));
    await advance(q.repo);

    const seen = await ticketView(q.repo, ticket.id);
    expect(seen.state).toBe("failed");
    expect(seen.problem).toBe(NOTHING_HOLDS);
    expect(await sh(q.tree, ["status", "--porcelain"])).toBe("?? src/a.rs");
  });

  test("is refused by name in the direct landing", async () => {
    const f = await landingFixture("true", null);
    await edit(f.tree, "src/a.rs");

    await expect(landTrack(f.repo, { track: "data", files: ["src/a.rs", "src/gone.rs"], messageFile: f.message }, f.deps)).rejects.toThrow(NOTHING_HOLDS);
  });
});
