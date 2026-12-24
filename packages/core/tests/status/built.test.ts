import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { findMilestone } from "../../src/ledger/items.ts";
import { builtTasks, withBuilt } from "../../src/status/built.ts";
import { collect } from "../../src/status/collect.ts";
import { renderMarkdown } from "../../src/status/markdown.ts";
import { Paint } from "../../src/status/table.ts";
import { renderTerminal } from "../../src/status/terminal.ts";
import { standingNow } from "../../src/views/claude.ts";
import { Records, type Repo } from "../../src/store/records.ts";
import { sh } from "../support/repo.ts";
import { makeTracked, type Tracked } from "../support/tracked.ts";

async function onTrack(tracked: Tracked, track: string, subject: string, trailer?: string): Promise<string> {
  const tree = tracked.trees[track] ?? "";
  const file = `src/${subject.replaceAll(/\W+/g, "-")}.rs`;
  await mkdir(join(tree, "src"), { recursive: true });
  await writeFile(join(tree, file), `${subject}\n`);
  await sh(tree, ["add", "--", file]);
  await sh(tree, ["commit", "-q", "-m", subject, ...(trailer === undefined ? [] : ["-m", trailer])]);
  return sh(tree, ["rev-parse", "--short=7", "HEAD"]);
}

const ledgerOf = (repo: Repo) => new Records(repo).readLedger();

describe("a task built and waiting", () => {
  test("is a task not landed that a commit on an open track's branch ahead of main names, at the newest such commit", async () => {
    const tracked = await makeTracked();
    await onTrack(tracked, "data", "feat: first go", "Task: B2:4 manifest");
    const newest = await onTrack(tracked, "data", "fix: second go", "Task: B2:4 manifest");
    await onTrack(tracked, "engine", "feat: store", "Task: B2:T9 store");

    const built = await builtTasks(tracked.repo, await ledgerOf(tracked.repo));

    expect(built.get("B2:4 manifest")).toEqual({ commit: newest, track: "data", at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) });
    expect(built.get("B2:T9 store")).toMatchObject({ track: "engine" });
    expect([...built.keys()].sort()).toEqual(["B2:4 manifest", "B2:T9 store"]);
  });

  test("reads landed once the task has landed, and a commit main already holds counts for nothing", async () => {
    const tracked = await makeTracked();
    await onTrack(tracked, "data", "feat: done again", "Task: B2:done");
    const picked = await onTrack(tracked, "engine", "feat: picked", "Task: B2:5 transcoder");
    await sh(tracked.root, ["cherry-pick", picked]);

    const built = await builtTasks(tracked.repo, await ledgerOf(tracked.repo));

    expect(built.size).toBe(0);
  });

  test("a branch whose track is not open counts for nothing", async () => {
    const tracked = await makeTracked();
    await onTrack(tracked, "data", "feat: first go", "Task: B2:4 manifest");
    const closed: Repo = { ...tracked.repo, config: { ...tracked.repo.config, tracks: tracked.repo.config.tracks.filter((track) => track.name !== "data") } };

    expect((await builtTasks(closed, await ledgerOf(closed))).size).toBe(0);
  });

  test("goes on the task's row and in its milestone's count, and the share does not count it", async () => {
    const tracked = await makeTracked();
    const commit = await onTrack(tracked, "data", "feat: first go", "Task: B2:4 manifest");

    const status = await collect(tracked.repo, await ledgerOf(tracked.repo));

    const row = status.rows.find((one) => one.id === "B2");
    expect(row?.tasks.find((task) => task.id === "4 manifest")?.built).toMatchObject({ commit, track: "data" });
    expect(row?.tasks.find((task) => task.id === "5 transcoder")).not.toHaveProperty("built");
    expect(row?.builtCount).toBe(1);
    expect(row?.share).toBe(0);
    expect(status.stagePct["B"]).toBe(0);
  });

  test("a milestone with nothing built carries no count of it", async () => {
    const tracked = await makeTracked();
    const ledger = await ledgerOf(tracked.repo);
    const status = await collect(tracked.repo, ledger);

    const rows = withBuilt(status.rows, new Map());

    expect(rows.find((one) => one.id === "B2")).not.toHaveProperty("builtCount");
    expect(findMilestone(ledger, "B2").tasks).toHaveLength(4);
  });

  test("the count's second figure is said by the standing block, tally status and its markdown", async () => {
    const tracked = await makeTracked();
    await onTrack(tracked, "data", "feat: first go", "Task: B2:4 manifest");

    const status = await collect(tracked.repo, await ledgerOf(tracked.repo));

    expect(renderTerminal(status, new Paint(false), 120)).toContain("0 of 4 tasks in, 1 built");
    expect(renderMarkdown(status)).toContain("0/4 in, 1 built; ");
    expect(await standingNow(tracked.repo)).toContain("| 0 of 4 tasks landed, 1 built; ");
  });
});
