import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { lineWaitOfTurn } from "../../src/land/turn-wait.ts";
import { turnLineWait } from "../../src/land/turn-line.ts";
import { LANDING_BUILD, lined } from "../support/running.ts";
import { tmpDir } from "../support/tmp.ts";

describe("a turn's time in the line, as the service reads it", () => {
  test("reads as still waiting while both files are there, so a tick between the two writes never sees a wait of 0", async () => {
    const result = join(await tmpDir("tally-turn-"), "t1-1");
    await mkdir(`${result}.tmp`, { recursive: true });
    await writeFile(join(`${result}.tmp`, "waiting"), "1000 2\n");
    await writeFile(join(`${result}.tmp`, "waited"), "4000\n");

    const read = await lineWaitOfTurn(result, new Date(5_000_000));

    expect(read).toMatchObject({ waiting: true, position: 2, ms: 4_000_000 });
  });

  test("is written as waited before waiting goes, in the turn's script", async () => {
    const { repo } = await lined([LANDING_BUILD]);
    const track = repo.config.tracks[0];
    if (track === undefined) throw new Error("no track");

    const lines = turnLineWait(repo, track, 3);
    const wrote = lines.findIndex((line) => line.includes('"$out/waited'));
    const removed = lines.findIndex((line) => line === 'rm -f "$out/waiting"');

    expect(wrote).toBeGreaterThan(-1);
    expect(removed).toBeGreaterThan(wrote);
  });
});
