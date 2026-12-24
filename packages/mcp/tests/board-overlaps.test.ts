import { describe, expect, test } from "vitest";
import { commitOn, edit } from "../../core/tests/support/landing.ts";
import { makeTracked } from "../../core/tests/support/tracked.ts";
import { serving, sessionOn } from "./support/calling.ts";

async function overlapping() {
  const made = await makeTracked();
  await commitOn(made.trees["data"]!, "src/shared.rs", "feat: data's side");
  await edit(made.trees["engine"]!, "src/shared.rs", "engine's side\n");
  const call = await serving(made.repo);
  return { ...made, call };
}

const SHARED = { files: [{ file: "src/shared.rs", tracks: ["data", "engine"] }], total: 1 };

describe("board_get's overlaps", () => {
  test("names the files two open tracks change, and fields selects or leaves it out", async () => {
    const { call } = await overlapping();

    const whole = await call("board_get", { rows: "open" });
    const only = await call("board_get", { fields: ["overlaps"] });
    const rowsOnly = await call("board_get", { rows: "open", fields: ["rows"] });

    expect(whole.structured["overlaps"]).toEqual(SHARED);
    expect(only.structured).toEqual({ overlaps: SHARED });
    expect(rowsOnly.structured["overlaps"]).toBeUndefined();
  });

  test("scope 'mine' keeps the overlaps of the session's own track", async () => {
    const { call, trees } = await overlapping();
    const data = await sessionOn(call, trees["data"]!);

    const mine = await call("board_get", { scope: "mine", sessionId: data, fields: ["overlaps"] });

    expect(mine.structured).toEqual({ overlaps: SHARED });
  });
});
