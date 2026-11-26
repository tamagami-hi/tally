import { lstat, mkdir, readFile, readdir, readlink, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { closeTrack } from "../../src/tracks/close.ts";
import { helped, isThere } from "../support/helped.ts";
import { sh } from "../support/repo.ts";
import { HAS_NO_MKFIFO, IS_ROOT, pipe, unreadable } from "../support/special.ts";

const NOW = new Date("2026-11-12T12:00:00.000Z");

describe("keeping only what can be copied", () => {
  test.skipIf(HAS_NO_MKFIFO)("a named pipe three folders deep is skipped and named, and every regular file is kept (skipped where mkfifo is missing)", async () => {
    const { repo, root, tree, operator } = await helped();
    const own = join(tree, ".temp", "helper");
    await writeFile(join(own, "notes.md"), "mine\n");
    await pipe(join(own, "a", "b", "c", "pipe"));
    await writeFile(join(own, "a", "b", "c", "data.txt"), "data\n");

    const closed = await closeTrack(repo, operator, "helper", NOW);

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

    const closed = await closeTrack(repo, operator, "helper", NOW);

    const link = join(root, ".temp", "closed", "helper", "dangling");
    expect((await lstat(link)).isSymbolicLink()).toBe(true);
    expect(await readlink(link)).toBe("nowhere");
    expect(closed.skipped).toBeUndefined();
  });

  test.skipIf(HAS_NO_MKFIFO)("a scratch tree of pipes and folders alone keeps nothing and makes no folder, and says what it skipped (skipped where mkfifo is missing)", async () => {
    const { repo, root, tree, operator } = await helped();
    await pipe(join(tree, ".temp", "helper", "one"));
    await pipe(join(tree, ".temp", "helper", "tmp", "two"));

    const closed = await closeTrack(repo, operator, "helper", NOW);

    expect(closed.kept).toBeUndefined();
    expect(await isThere(join(root, ".temp", "closed"))).toBe(false);
    expect(closed.skipped).toEqual({ total: 2, paths: [".temp/helper/one", ".temp/helper/tmp/two"] });
  });

  test.skipIf(HAS_NO_MKFIFO)("names the first five it skipped and counts them all (skipped where mkfifo is missing)", async () => {
    const { repo, tree, operator } = await helped();
    await writeFile(join(tree, ".temp", "helper", "notes.md"), "mine\n");
    for (const name of ["p1", "p2", "p3", "p4", "p5", "p6", "p7"]) await pipe(join(tree, ".temp", "helper", "pipes", name));

    const closed = await closeTrack(repo, operator, "helper", NOW);

    expect(closed.skipped).toEqual({ total: 7, paths: ["p1", "p2", "p3", "p4", "p5"].map((name) => `.temp/helper/pipes/${name}`) });
  });
});

describe("a keep that fails", () => {
  test.skipIf(IS_ROOT)("part way leaves no folder under .temp/closed/, and the track as it was (skipped as root, who reads every file)", async () => {
    const { repo, root, tree, operator } = await helped();
    await writeFile(join(tree, ".temp", "helper", "notes.md"), "mine\n");
    await mkdir(join(tree, ".temp", "helper", "deep"), { recursive: true });
    await unreadable(join(tree, ".temp", "helper", "deep", "locked.md"));

    await expect(closeTrack(repo, operator, "helper", NOW)).rejects.toThrow(/EACCES|permission denied/);

    expect(await readdir(join(root, ".temp", "closed"))).toEqual([]);
    expect(await isThere(join(tree, ".temp", "helper", "notes.md"))).toBe(true);
    expect(await sh(root, ["branch", "--list", "track/helper"])).toContain("track/helper");
  });
});
