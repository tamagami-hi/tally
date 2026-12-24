import { describe, expect, test } from "vitest";
import { fingerprint } from "../../src/land/paths.ts";
import { joinQueue, ticketView } from "../../src/land/queue.ts";
import { landTrack } from "../../src/land/run.ts";
import { advance } from "../../src/land/turn.ts";
import type { Repo } from "../../src/store/records.ts";
import { edit, landingFixture } from "../support/landing.ts";
import { landing, ready } from "../support/queue.ts";
import { sh } from "../support/repo.ts";

const NEITHER = "the landing links deps for its checks, and neither the worktree nor the main checkout has one";

const linking = (repo: Repo): Repo => ({ ...repo, config: { ...repo.config, commands: { ...repo.config.commands, landing: { link: ["deps"] } } } });

describe("a landing that runs no check, where no copy of a linked folder exists", () => {
  test("lands documentation on verified code through the queue, as in 0.12.1, and an ordinary landing there is still refused at the join", async () => {
    const q = await ready();
    const repo = linking(q.repo);
    const verified = await fingerprint(q.root, repo.config);
    await edit(q.tree, "docs/note.md", "# a note\n");
    await edit(q.engine.tree, "src/e.rs");

    const ticket = await joinQueue(repo, q.session, landing(["docs/note.md"], { verified }));
    await advance(repo);

    expect((await ticketView(repo, ticket.id)).state).toBe("landed");
    await expect(joinQueue(repo, q.engine.session, landing(["src/e.rs"]))).rejects.toThrow(NEITHER);
  });

  test("lands documentation on verified code in the direct landing, and an ordinary direct landing there is still refused", async () => {
    const f = await landingFixture("true", { link: ["deps"] });
    const verified = await fingerprint(f.root, f.repo.config);
    await edit(f.tree, "docs/note.md", "# a note\n");

    await landTrack(f.repo, { track: "data", files: ["docs/note.md"], messageFile: f.message, verifiedCode: verified }, f.deps);
    await edit(f.tree, "src/new.rs");

    expect(await sh(f.root, ["log", "-1", "--format=%s", "main"])).toBe("feat(data): the task");
    await expect(landTrack(f.repo, { track: "data", files: ["src/new.rs"], messageFile: f.message }, f.deps)).rejects.toThrow(NEITHER);
  });
});
