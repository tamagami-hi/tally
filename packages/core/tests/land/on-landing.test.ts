import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { joinQueue, queueFile } from "../../src/land/queue.ts";
import { landTrack } from "../../src/land/run.ts";
import { advance } from "../../src/land/turn.ts";
import { openSession } from "../../src/state/sessions.ts";
import { reopenRepo } from "../../src/store/records.ts";
import { openTrack } from "../../src/tracks/open.ts";
import { landingFixture } from "../support/landing.ts";
import { runHead } from "../support/queue.ts";
import { sh } from "../support/repo.ts";

async function committed(tree: string, file: string, subject: string): Promise<string> {
  await writeFile(join(tree, file), `${subject}\n`);
  await sh(tree, ["add", "--", file]);
  await sh(tree, ["commit", "-q", "-m", subject]);
  return sh(tree, ["rev-parse", "--short=7", "HEAD"]);
}

async function stacked() {
  const f = await landingFixture("true");
  await committed(f.tree, "src/base.rs", "feat: the base");
  const operator = await openSession(f.repo, { worktree: f.root, agent: "operator" });
  const opened = await openTrack(f.repo, operator, { name: "web", purpose: "the web part", on: "data", paths: ["src/child.rs"] });
  const repo = await reopenRepo(f.repo);
  await committed(opened.track.worktree, "src/child.rs", "feat: the child");
  await committed(f.root, "README.md", "docs: main moves meanwhile");
  const data = await openSession(repo, { worktree: f.tree, agent: "claude" });
  const web = await openSession(repo, { worktree: opened.track.worktree, agent: "kiro" });
  return { ...f, repo, data, web, child: opened.track.worktree };
}

const turnTaken = async (repo: Awaited<ReturnType<typeof stacked>>["repo"]): Promise<void> => {
  await advance(repo);
  expect(await runHead(repo)).toBe(0);
  await advance(repo);
};

describe("landing a track that stands on another", () => {
  test("is refused at the join while its base has not landed, and no ticket is made", async () => {
    const { repo, web } = await stacked();

    await expect(joinQueue(repo, web, { files: [] })).rejects.toThrow("web stands on data, which has not landed; land data first");
    expect((await queueFile(repo).read()).tickets).toEqual([]);
  });

  test("once its base has landed through the queue, under new hashes, it lands its own commits only, and the paths guard sees only its own files", async () => {
    const { repo, root, data, web } = await stacked();
    await joinQueue(repo, data, { files: [] });
    await turnTaken(repo);

    const ticket = await joinQueue(repo, web, { files: [] });
    await turnTaken(repo);

    const landed = (await queueFile(repo).read()).tickets.find((one) => one.id === ticket.id);
    expect(landed).toMatchObject({ state: "landed" });
    expect(landed?.landed?.commits).toHaveLength(1);
    expect((await sh(root, ["log", "--format=%s", "main"])).split("\n").filter((subject) => subject === "feat: the base")).toHaveLength(1);
    expect(await sh(root, ["log", "-1", "--format=%s", "main"])).toBe("feat: the child");
  });

  test("the direct landing is refused the same way while its base has not landed", async () => {
    const { repo } = await stacked();

    await expect(landTrack(repo, { track: "web", files: [] })).rejects.toThrow("web stands on data, which has not landed; land data first");
  });
});
