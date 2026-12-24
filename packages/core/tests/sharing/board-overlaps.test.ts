import { describe, expect, test } from "vitest";
import { boardOverlaps } from "../../src/status/overlaps.ts";
import { collect } from "../../src/status/collect.ts";
import { Records } from "../../src/store/records.ts";
import { commitOn, edit } from "../support/landing.ts";
import { makeTracked } from "../support/tracked.ts";

describe("the files two open tracks change, for the board", () => {
  test("are in the status with the tracks that change each and the total", async () => {
    const { repo, trees } = await makeTracked();
    await commitOn(trees["data"]!, "src/shared.rs", "feat: data's side");
    await edit(trees["engine"]!, "src/shared.rs", "engine's side\n");
    await edit(trees["engine"]!, "src/engine-only.rs");

    const status = await collect(repo, await new Records(repo).readLedger());

    expect(status.overlaps).toEqual({ files: [{ file: "src/shared.rs", tracks: ["data", "engine"] }], total: 1 });
  });

  test("are at most twenty, with the total of all", async () => {
    const { repo, trees } = await makeTracked();
    for (let n = 0; n < 23; n += 1) {
      const file = `src/f${String(n).padStart(2, "0")}.rs`;
      await edit(trees["data"]!, file);
      await edit(trees["engine"]!, file);
    }

    const found = await boardOverlaps(repo);

    expect(found.total).toBe(23);
    expect(found.files).toHaveLength(20);
    expect(found.files[0]).toEqual({ file: "src/f00.rs", tracks: ["data", "engine"] });
  });

  test("are none when no file is changed by two tracks", async () => {
    const { repo, trees } = await makeTracked();
    await edit(trees["data"]!, "src/data.rs");

    expect(await boardOverlaps(repo)).toEqual({ files: [], total: 0 });
  });
});
