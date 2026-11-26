import { chmod, mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { closeTrack } from "../../src/tracks/close.ts";
import { helped, isThere } from "../support/helped.ts";
import { sh } from "../support/repo.ts";

const NOW = new Date("2026-11-12T12:00:00.000Z");
const IS_ROOT = process.getuid?.() === 0;

async function unreadable(path: string): Promise<void> {
  await writeFile(path, "locked\n");
  await chmod(path, 0o000);
}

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
