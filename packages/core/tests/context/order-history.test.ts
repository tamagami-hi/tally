import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { sessionBrief } from "../../src/context/brief.ts";
import type { OrderBrief } from "../../src/context/order.ts";
import { openSession } from "../../src/state/sessions.ts";
import type { Repo } from "../../src/store/records.ts";
import { cycling } from "../support/cycling.ts";

const withPaths = (repo: Repo, paths: string[]): Repo => ({ ...repo, config: { ...repo.config, tracks: repo.config.tracks.map((track) => (track.name === "eng" ? { ...track, paths } : track)) } });

async function ordering(paths?: string[]) {
  const made = await cycling();
  const repo = paths === undefined ? made.repo : withPaths(made.repo, paths);
  const eng = await openSession(repo, { worktree: join(made.root, ".temp/worktrees/eng"), agent: "kiro" });
  return { ...made, repo, order: async (room?: number) => (await sessionBrief(repo, eng, "order", room === undefined ? {} : { room })) as OrderBrief };
}

describe("the work order's history", () => {
  test("carries the newest tasks whose commits touched the track's paths", async () => {
    const { order, landed } = await ordering(["a.txt"]);

    expect((await order()).history).toEqual([{ task: "A1:1 read", commit: landed, on: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }]);
  });

  test("a track with no paths gets none", async () => {
    const { order } = await ordering();

    expect(await order()).not.toHaveProperty("history");
  });

  test("is left out first when the order does not fit, whole rows, named with how to read them", async () => {
    const { order } = await ordering(["a.txt"]);
    const whole = await order();
    const room = JSON.stringify(whole.rules).length + 2 + JSON.stringify(whole.cited).length + 2;

    const tight = await order(room);

    expect(tight.rules).toEqual(whole.rules);
    expect(tight.cited).toEqual(whole.cited);
    expect(tight.history).toEqual([]);
    expect(tight.historyLeftOut).toEqual({ count: 1, read: "covering with the track's paths answers them" });
  });
});
