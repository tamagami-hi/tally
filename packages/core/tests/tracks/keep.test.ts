import { lstat, mkdir, readFile, readdir, readlink, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { landingCheckoutPath, openLandingCheckout } from "../../src/land/checkout.ts";
import type { Repo } from "../../src/store/records.ts";
import { closeTrack } from "../../src/tracks/close.ts";
import { freeSpaceAt } from "../../src/tracks/floor.ts";
import { openTrack } from "../../src/tracks/open.ts";
import { helped, isThere } from "../support/helped.ts";
import { sh } from "../support/repo.ts";
import { HAS_NO_MKFIFO, IS_ROOT, pipe, unreadable } from "../support/special.ts";

const NOW = new Date("2026-11-12T12:00:00.000Z");
const PLENTY = { freeSpace: async (): Promise<number> => 1024 ** 4 };

describe("keeping only what can be copied", () => {
  test.skipIf(HAS_NO_MKFIFO)("a named pipe three folders deep is skipped and named, and every regular file is kept (skipped where mkfifo is missing)", async () => {
    const { repo, root, tree, operator } = await helped();
    const own = join(tree, ".temp", "helper");
    await writeFile(join(own, "notes.md"), "mine\n");
    await pipe(join(own, "a", "b", "c", "pipe"));
    await writeFile(join(own, "a", "b", "c", "data.txt"), "data\n");

    const closed = await closeTrack(repo, operator, "helper", NOW, PLENTY);

    const kept = join(root, ".temp", "closed", "helper");
    expect(closed.kept).toBe(kept);
    expect(await readFile(join(kept, "notes.md"), "utf8")).toBe("mine\n");
    expect(await readFile(join(kept, "a", "b", "c", "data.txt"), "utf8")).toBe("data\n");
    expect(await isThere(join(kept, "a", "b", "c", "pipe"))).toBe(false);
    expect(closed.skipped).toEqual({ total: 1, paths: [".temp/helper/a/b/c/pipe"] });
    expect(await isThere(tree)).toBe(false);
  });

  test("a broken link at the top level is kept as a link, judged without following it", async () => {
    const { repo, root, tree, operator } = await helped();
    await symlink("nowhere", join(tree, ".temp", "helper", "dangling"));

    const closed = await closeTrack(repo, operator, "helper", NOW, PLENTY);

    const link = join(root, ".temp", "closed", "helper", "dangling");
    expect((await lstat(link)).isSymbolicLink()).toBe(true);
    expect(await readlink(link)).toBe("nowhere");
    expect(closed.skipped).toBeUndefined();
  });

  test("the track's own notes folder behind a link is read through it, and its files are kept, while other links stay links", async () => {
    const { repo, root, tree, operator } = await helped();
    await rm(join(tree, ".temp", "helper"), { recursive: true });
    await mkdir(join(tree, ".temp", "real-notes"), { recursive: true });
    await writeFile(join(tree, ".temp", "real-notes", "notes.md"), "mine\n");
    await symlink("real-notes", join(tree, ".temp", "helper"));
    await symlink("real-notes", join(tree, ".temp", "other-link"));

    await closeTrack(repo, operator, "helper", NOW, PLENTY);

    const kept = join(root, ".temp", "closed", "helper");
    expect(await lstat(join(kept, "notes.md")).then((info) => info.isFile(), () => false)).toBe(true);
    expect(await readFile(join(kept, "notes.md"), "utf8")).toBe("mine\n");
    expect((await lstat(join(kept, "other-link"))).isSymbolicLink()).toBe(true);
  });

  test.skipIf(HAS_NO_MKFIFO)("a scratch tree of pipes and folders alone keeps nothing and makes no folder, and says what it skipped (skipped where mkfifo is missing)", async () => {
    const { repo, root, tree, operator } = await helped();
    await pipe(join(tree, ".temp", "helper", "one"));
    await pipe(join(tree, ".temp", "helper", "tmp", "two"));

    const closed = await closeTrack(repo, operator, "helper", NOW, PLENTY);

    expect(closed.kept).toBeUndefined();
    expect(await isThere(join(root, ".temp", "closed"))).toBe(false);
    expect(closed.skipped).toEqual({ total: 2, paths: [".temp/helper/one", ".temp/helper/tmp/two"] });
  });

  test.skipIf(HAS_NO_MKFIFO)("names the first five it skipped and counts them all (skipped where mkfifo is missing)", async () => {
    const { repo, tree, operator } = await helped();
    await writeFile(join(tree, ".temp", "helper", "notes.md"), "mine\n");
    for (const name of ["p1", "p2", "p3", "p4", "p5", "p6", "p7"]) await pipe(join(tree, ".temp", "helper", "pipes", name));

    const closed = await closeTrack(repo, operator, "helper", NOW, PLENTY);

    expect(closed.skipped).toEqual({ total: 7, paths: ["p1", "p2", "p3", "p4", "p5"].map((name) => `.temp/helper/pipes/${name}`) });
  });
});

describe("a keep that fails", () => {
  test.skipIf(IS_ROOT)("part way leaves no folder under .temp/closed/, and the track as it was (skipped as root, who reads every file)", async () => {
    const { repo, root, tree, operator } = await helped();
    await writeFile(join(tree, ".temp", "helper", "notes.md"), "mine\n");
    await mkdir(join(tree, ".temp", "helper", "deep"), { recursive: true });
    await unreadable(join(tree, ".temp", "helper", "deep", "locked.md"));

    await expect(closeTrack(repo, operator, "helper", NOW, PLENTY)).rejects.toThrow(/EACCES|permission denied/);

    expect(await readdir(join(root, ".temp", "closed"))).toEqual([]);
    expect(await isThere(join(tree, ".temp", "helper", "notes.md"))).toBe(true);
    expect(await sh(root, ["branch", "--list", "track/helper"])).toContain("track/helper");
  });
});

describe("the configured temporary folder", () => {
  const withTmpdir = (repo: Repo, tmpdir: string): Repo => ({ ...repo, config: { ...repo.config, commands: { ...repo.config.commands, tmpdir } } });

  test("is left out of the copy when it lies under the worktree's .temp/, and the answer names it", async () => {
    const { repo, root, tree, operator } = await helped();
    await mkdir(join(tree, ".temp", "helper", "tmp", "run-0"), { recursive: true });
    await writeFile(join(tree, ".temp", "helper", "tmp", "run-0", "run.log"), "scratch\n");
    await writeFile(join(tree, ".temp", "helper", "notes.md"), "mine\n");

    const closed = await closeTrack(withTmpdir(repo, ".temp/{track}/tmp"), operator, "helper", NOW, PLENTY);

    const kept = join(root, ".temp", "closed", "helper");
    expect(await readdir(kept)).toEqual(["notes.md"]);
    expect(closed.leftOut).toBe(".temp/helper/tmp");
  });

  test("is left out where it lies deeper, and a file beside it is kept", async () => {
    const { repo, root, tree, operator } = await helped();
    await mkdir(join(tree, ".temp", "runs", "tmp"), { recursive: true });
    await writeFile(join(tree, ".temp", "runs", "tmp", "t.txt"), "scratch\n");
    await writeFile(join(tree, ".temp", "runs", "plan.md"), "plan\n");

    const closed = await closeTrack(withTmpdir(repo, ".temp/runs/tmp"), operator, "helper", NOW, PLENTY);

    expect(await readdir(join(root, ".temp", "closed", "helper", "runs"))).toEqual(["plan.md"]);
    expect(closed.leftOut).toBe(".temp/runs/tmp");
  });

  test("changes nothing when it lies elsewhere, or names the track's own notes folder itself", async () => {
    for (const tmpdir of ["build/tmp", ".temp/{track}"]) {
      const { repo, root, tree, operator } = await helped();
      await mkdir(join(tree, ".temp", "helper", "tmp"), { recursive: true });
      await writeFile(join(tree, ".temp", "helper", "tmp", "t.txt"), "scratch\n");

      const closed = await closeTrack(withTmpdir(repo, tmpdir), operator, "helper", NOW, PLENTY);

      expect(await readFile(join(root, ".temp", "closed", "helper", "tmp", "t.txt"), "utf8")).toBe("scratch\n");
      expect(closed.leftOut).toBeUndefined();
    }
  });
});

describe("the disk's floor", () => {
  const MIB = 1024 * 1024;

  test("refuses a keep that would leave under 1 GiB free, naming both numbers in MB and what to do, and writes nothing", async () => {
    const { repo, root, tree, operator } = await helped();
    await writeFile(join(tree, ".temp", "helper", "notes.md"), "x".repeat(3 * MIB));
    await openLandingCheckout(tree, "helper");
    const asked: string[] = [];
    const freeSpace = async (path: string): Promise<number> => {
      asked.push(path);
      return 1000 * MIB;
    };

    const refused = closeTrack(repo, operator, "helper", NOW, { freeSpace });

    await expect(refused).rejects.toThrow(`keeping the notes of track helper would copy 3 MB where 1000 MB are free, and tally leaves at least 1024 MB free on that disk; free space there, or delete from ${join(tree, ".temp")}/ what need not be kept, then close the track again`);
    expect(asked).toEqual([join(root, ".temp", "closed")]);
    expect(await isThere(join(root, ".temp", "closed"))).toBe(false);
    expect(await isThere(landingCheckoutPath(tree, "helper"))).toBe(true);
    expect(await sh(root, ["branch", "--list", "track/helper"])).toContain("track/helper");
  });

  test("goes on when the free space cannot be read, and is not asked when there is nothing to keep", async () => {
    const { repo, root, tree, operator, fresh, data } = await helped();
    await writeFile(join(tree, ".temp", "helper", "notes.md"), "mine\n");
    const unreadable = async (): Promise<number> => {
      throw new Error("statfs is not there");
    };

    const closed = await closeTrack(repo, operator, "helper", NOW, { freeSpace: unreadable });
    const again = await openTrack(await fresh(), data, { name: "other", purpose: "nothing kept" });
    const empty = await closeTrack(await fresh(), operator, "other", NOW, { freeSpace: async () => 0 });

    expect(closed.kept).toBe(join(root, ".temp", "closed", "helper"));
    expect(empty.kept).toBeUndefined();
    expect(again.track.name).toBe("other");
  });

  test("reads the free space of the nearest folder that is there", async () => {
    const { root } = await helped();

    const free = await freeSpaceAt(join(root, ".temp", "closed", "not", "yet"));

    expect(typeof free).toBe("number");
  });
});
