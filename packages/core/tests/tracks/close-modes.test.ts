import { chmod, mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { closeTrack } from "../../src/tracks/close.ts";
import { helped, isThere } from "../support/helped.ts";
import { sh } from "../support/repo.ts";
import { IS_ROOT, unreadable } from "../support/special.ts";

const NOW = new Date("2026-11-12T12:00:00.000Z");
const PLENTY = async (): Promise<number> => 1024 ** 4;
const READ_ONLY = 0o555;
const OWNER_ALL = 0o700;

const toRestore: string[] = [];

const listed = async (folder: string): Promise<string[]> => (await readdir(folder, { recursive: true }).catch((error: NodeJS.ErrnoException) => [`(${String(error.code)})`])).sort();

async function readOnlyFolder(folder: string, file: string): Promise<void> {
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, file), "x\n");
  await chmod(folder, READ_ONLY);
  toRestore.push(folder);
}

describe.skipIf(IS_ROOT)("a read-only folder in a track's notes (skipped as root, who may write any folder)", () => {
  afterEach(async () => {
    for (const folder of toRestore.splice(0)) await chmod(folder, 0o755).catch(() => undefined);
  });

  test("the planner's case closes: no note is lost, the kept copy holds every file with its folders writable, and the worktree and branch are gone", async () => {
    const { repo, root, tree, operator } = await helped();
    const own = join(tree, ".temp", "helper");
    await readOnlyFolder(join(own, "zcache", "ro"), "f");
    await writeFile(join(own, "plan.md"), "important\n");

    const said = await closeTrack(repo, operator, "helper", NOW, { freeSpace: PLENTY }).then(() => "closed", (error: Error) => error.message);
    toRestore.push(join(root, ".temp", "closed", "helper", "zcache", "ro"));

    const kept = join(root, ".temp", "closed", "helper");
    expect([...(await listed(own)), ...(await listed(join(root, ".temp", "closed")))].some((path) => path.endsWith("plan.md"))).toBe(true);
    expect(said).toBe("closed");
    expect(await readFile(join(kept, "plan.md"), "utf8")).toBe("important\n");
    expect(await readFile(join(kept, "zcache", "ro", "f"), "utf8")).toBe("x\n");
    expect((await stat(join(kept, "zcache", "ro"))).mode & OWNER_ALL).toBe(OWNER_ALL);
    expect(await isThere(tree)).toBe(false);
    expect(await sh(root, ["branch", "--list", "track/helper"])).toBe("");
  });

  test("a folder tally can neither write nor make writable refuses the close before anything is copied or removed, naming it", async () => {
    const { repo, root, tree, operator } = await helped();
    const own = join(tree, ".temp", "helper");
    await writeFile(join(own, "plan.md"), "important\n");
    for (const name of ["a", "b", "c", "d", "e", "f", "g"]) await readOnlyFolder(join(own, "held", name), "x");
    const makeWritable = async (): Promise<void> => {
      throw new Error("EPERM: operation not permitted");
    };

    const refused = closeTrack(repo, operator, "helper", NOW, { freeSpace: PLENTY, makeWritable });

    const named = ["a", "b", "c", "d", "e"].map((name) => `.temp/helper/held/${name}`).join(", ");
    await expect(refused).rejects.toThrow(`track helper's worktree holds 7 folders that tally can neither write nor make writable, so git could not remove them: ${named} and 2 more; remove them, or change their owner, then close the track again`);
    expect(await isThere(join(root, ".temp", "closed"))).toBe(false);
    expect(await readFile(join(own, "plan.md"), "utf8")).toBe("important\n");
    expect(await sh(root, ["branch", "--list", "track/helper"])).toContain("track/helper");
  });

  test("a copy that fails after a read-only folder was copied leaves nothing, and the error that leaves is the copy's own", async () => {
    const { repo, root, tree, operator } = await helped();
    const own = join(tree, ".temp", "helper");
    await unreadable(join(own, "b", "locked.md"));
    await readOnlyFolder(join(own, "a-ro"), "f");
    const leaveAsItIs = async (): Promise<void> => undefined;

    const refused = closeTrack(repo, operator, "helper", NOW, { freeSpace: PLENTY, makeWritable: leaveAsItIs });

    await expect(refused).rejects.toThrow(/^EACCES: permission denied, (copyfile|open) '.*locked\.md'/);
    expect(await listed(join(root, ".temp", "closed"))).toEqual([]);
    expect(await isThere(join(own, "a-ro", "f"))).toBe(true);
  });
});
