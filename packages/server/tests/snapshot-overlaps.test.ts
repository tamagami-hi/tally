import { describe, expect, test } from "vitest";
import { snapshot } from "../src/watcher.ts";
import { commitOn, edit } from "../../core/tests/support/landing.ts";
import { makeTracked } from "../../core/tests/support/tracked.ts";

describe("the board's snapshot", () => {
  test("holds the files two open tracks change", async () => {
    const { repo, trees } = await makeTracked();
    await commitOn(trees["data"]!, "src/shared.rs", "feat: data's side");
    await edit(trees["engine"]!, "src/shared.rs", "engine's side\n");

    const { status } = await snapshot(repo);

    expect(status.overlaps).toEqual({ files: [{ file: "src/shared.rs", tracks: ["data", "engine"] }], total: 1 });
  });
});
