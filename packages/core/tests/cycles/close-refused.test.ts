import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { closeCycle } from "../../src/cycles/close.ts";
import { readCycles } from "../../src/cycles/file.ts";
import { readTracks } from "../../src/tracks/file.ts";
import { AT, cycling } from "../support/cycling.ts";
import { isThere } from "../support/helped.ts";

const SAID = "yes, close the first cycle";
const MIB = 1024 * 1024;
const UNDER_THE_FLOOR = async (): Promise<number> => 100 * MIB;
const PLENTY = async (): Promise<number> => 1024 ** 4;

describe("a cycle's close that a track's keep refuses", () => {
  test("says which track stopped it, with the track's own refusal, and closes the cycle when called again once the cause is gone", async () => {
    const made = await cycling();
    const docs = join(made.root, ".temp", "worktrees", "docs");
    await writeFile(join(docs, ".temp", "docs", "notes.md"), "the page so far\n");
    const input = { summary: "the reader is built", said: SAID };

    const refused = closeCycle(made.repo, made.operator, input, AT, undefined, { freeSpace: UNDER_THE_FLOOR });

    await expect(refused).rejects.toThrow(/^cycle 1 was not closed, since its track docs could not be closed \(keeping the notes of track docs would copy 1 MB where 100 MB are free, .*\); the tracks it closed before that stay closed \(none\), and cycle_close closes the cycle when it is called again once the cause is gone$/);
    expect((await readCycles((await made.fresh()).recordsDir)).current).toBe(1);
    expect(await isThere(docs)).toBe(true);

    const closed = await closeCycle(await made.fresh(), made.operator, input, AT, undefined, { freeSpace: PLENTY });

    expect(closed).toMatchObject({ cycle: 1, tracksClosed: ["docs"] });
    expect(await isThere(docs)).toBe(false);
    expect((await readTracks((await made.fresh()).recordsDir)).tracks.map((track) => track.name)).toEqual(["eng"]);
  });
});
