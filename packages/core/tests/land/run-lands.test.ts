import { describe, expect, test } from "vitest";
import { landTrack, type LandDeps } from "../../src/land/run.ts";
import type { Repo } from "../../src/store/records.ts";
import { commitOn, edit, landingFixture } from "../support/landing.ts";
import { sh } from "../support/repo.ts";

const limited = (repo: Repo, paths: string[]): Repo => ({ ...repo, config: { ...repo.config, tracks: repo.config.tracks.map((track) => (track.name === "data" ? { ...track, paths } : track)) } });

describe("the direct landing checks what it fast-forwards", () => {
  test("a commit outside the paths made while its tests run does not land, and the landing's own commit is undone", async () => {
    const f = await landingFixture("true", null);
    const repo = limited(f.repo, ["web"]);
    await edit(f.tree, "web/a.ts");
    const deps: LandDeps = { runTests: async (cwd) => { await commitOn(cwd, "src/outside.rs", "feat: slipped in during the tests"); }, log: () => undefined };
    const main = await f.main();

    await expect(landTrack(repo, { track: "data", files: ["web/a.ts"], messageFile: f.message }, deps)).rejects.toThrow("already committed on track/data: src/outside.rs; track_edit with addPaths");

    expect(await f.main()).toBe(main);
    expect(await sh(f.tree, ["status", "--porcelain"])).toBe("A  web/a.ts");
  });

  test("a commit made after the check, before the fast-forward, is not fast-forwarded", async () => {
    const f = await landingFixture("true", null);
    const repo = limited(f.repo, ["web"]);
    await edit(f.tree, "web/a.ts");
    const deps: LandDeps = { runTests: async () => undefined, log: () => undefined, afterTests: async () => { await commitOn(f.tree, "src/late.rs", "feat: slipped in after the check"); } };

    const landed = await landTrack(repo, { track: "data", files: ["web/a.ts"], messageFile: f.message }, deps);

    expect(landed.commits).toHaveLength(1);
    expect(await sh(f.root, ["log", "-1", "--format=%s", "main"])).toBe("feat(data): the task");
    expect(await sh(f.root, ["ls-tree", "--name-only", "main", "src/late.rs"])).toBe("");
  });
});
