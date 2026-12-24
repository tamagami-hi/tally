import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { assertBaseLanded, standsOn } from "../../src/tracks/on.ts";
import { listTracks } from "../../src/tracks/list.ts";
import { openSession } from "../../src/state/sessions.ts";
import { openTrack } from "../../src/tracks/open.ts";
import { Records, reopenRepo } from "../../src/store/records.ts";
import { collect } from "../../src/status/collect.ts";
import { opening } from "../support/opening.ts";
import { sh } from "../support/repo.ts";

const NOW = new Date("2026-12-24T10:00:00.000Z");

async function committed(tree: string, file: string, subject: string): Promise<string> {
  await writeFile(join(tree, file), `${subject}\n`);
  await sh(tree, ["add", "--", file]);
  await sh(tree, ["commit", "-q", "-m", subject]);
  return sh(tree, ["rev-parse", "HEAD"]);
}

describe("a track opened on another track", () => {
  test("starts its branch at the base's head, and the track keeps on, which the config and track_list read", async () => {
    const { repo, root, trees, operator } = await opening();
    const head = await committed(trees["data"] ?? "", "a.rs", "feat: the base");

    const opened = await openTrack(repo, operator, { name: "web", purpose: "the web part", on: "data" }, NOW);

    expect(opened.track).toMatchObject({ name: "web", on: "data" });
    expect(await sh(root, ["rev-parse", "track/web"])).toBe(head);
    const stored = JSON.parse(await readFile(join(root, "docs/records/tracks.json"), "utf8")) as { tracks: { on?: string }[] };
    expect(stored.tracks[0]?.on).toBe("data");
    const fresh = await reopenRepo(repo);
    expect(fresh.config.tracks.find((track) => track.name === "web")).toMatchObject({ on: "data" });
    expect((await listTracks(fresh)).find((track) => track.name === "web")).toMatchObject({ on: "data" });
  });

  test("an operator session opens one on any open track, a track's session only on its own, and on names an open track", async () => {
    const { repo, data, operator } = await opening();

    await expect(openTrack(repo, data, { name: "x1", purpose: "p", on: "engine" }, NOW)).rejects.toThrow(`session ${data.id} is bound to track data and may open a track only on data, not on engine`);
    await expect(openTrack(repo, operator, { name: "x2", purpose: "p", on: "nowhere" }, NOW)).rejects.toThrow("no open track 'nowhere' to stand on; the tracks are data, engine");
    const own = await openTrack(repo, data, { name: "x3", purpose: "p", on: "data" }, NOW);
    expect(own.track).toMatchObject({ parent: "data", on: "data" });
    const both = await openTrack(await reopenRepo(repo), operator, { name: "x4", purpose: "p", parent: "engine", on: "data" }, NOW);
    expect(both.track).toMatchObject({ parent: "engine", on: "data" });
  });
});

describe("a track on a base that has not landed", () => {
  test("is held back while the base has commits main has not, read as the paths guard reads them", async () => {
    const { repo, trees, operator } = await opening();
    await committed(trees["data"] ?? "", "a.rs", "feat: the base");
    await openTrack(repo, operator, { name: "web", purpose: "the web part", on: "data" }, NOW);
    const fresh = await reopenRepo(repo);

    expect(await standsOn(fresh, "web")).toEqual({ refusal: "web stands on data, which has not landed; land data first" });
    expect(await standsOn(fresh, "data")).toEqual({});
  });

  test("lands as any track once the base has no commit main lacks", async () => {
    const { repo, root, trees, operator } = await opening();
    const base = await committed(trees["data"] ?? "", "a.rs", "feat: the base");
    await openTrack(repo, operator, { name: "web", purpose: "the web part", on: "data" }, NOW);
    await sh(root, ["cherry-pick", base]);

    expect(await standsOn(await reopenRepo(repo), "web")).toEqual({});
  });

  test("a base that is no longer open holds nothing back, and the notice says what lands", async () => {
    const { repo, root, trees, operator } = await opening();
    await committed(trees["data"] ?? "", "a.rs", "feat: the base");
    await openTrack(repo, operator, { name: "web", purpose: "the web part", on: "data" }, NOW);
    const gone = await reopenRepo(repo);
    const closed = { ...gone, config: { ...gone.config, tracks: gone.config.tracks.filter((track) => track.name !== "data") } };

    expect(await standsOn(closed, "web")).toEqual({ notice: "web stood on data, which is no longer open, so it lands as any track: every commit of its branch that main does not already hold lands with it" });
    expect(root).toBeDefined();
  });
});

describe("a base that cannot be read", () => {
  test("holds the landing back and says what could not be read", async () => {
    const { repo } = await opening();
    const ghost = { name: "ghost", worktree: ".temp/worktrees/ghost", branch: "track/ghost" };
    const web = { name: "web", worktree: ".temp/worktrees/web", branch: "track/web", on: "ghost" };
    const odd = { ...repo, config: { ...repo.config, tracks: [...repo.config.tracks, ghost, web] } };

    const read = await standsOn(odd, "web");

    expect(read.refusal).toMatch(/^web stands on ghost, and ghost's commits that main has not could not be read: /);
    await expect(assertBaseLanded(odd, "web")).rejects.toThrow("web stands on ghost, and ghost's commits that main has not could not be read");
  });
});

describe("the board's track rows", () => {
  test("carry on for a track opened on another, and nothing for the rest", async () => {
    const { repo, operator } = await opening();
    await openTrack(repo, operator, { name: "web", purpose: "the web part", on: "data" }, NOW);
    const fresh = await reopenRepo(repo);

    const status = await collect(fresh, await new Records(fresh).readLedger());

    expect(status.tracks.find((row) => row.track === "web")).toMatchObject({ on: "data" });
    expect(status.tracks.find((row) => row.track === "data")).not.toHaveProperty("on");
  });
});

describe("who opened it, and the session that works in it", () => {
  test("a session opens in a track opened on another as in any track", async () => {
    const { repo, operator } = await opening();
    const opened = await openTrack(repo, operator, { name: "web", purpose: "the web part", on: "data" }, NOW);

    const session = await openSession(await reopenRepo(repo), { worktree: opened.track.worktree, agent: "claude" });

    expect(session.track).toBe("web");
  });
});
