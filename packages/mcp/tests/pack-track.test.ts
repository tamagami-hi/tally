import { describe, expect, test } from "vitest";
import { makeTracked } from "../../core/tests/support/tracked.ts";
import { serving, sessionOn } from "./support/calling.ts";

async function tracked() {
  const made = await makeTracked();
  const call = await serving(made.repo);
  return { ...made, call, data: await sessionOn(call, made.trees["data"]!), operator: await sessionOn(call, made.root, "op") };
}

describe("context_pack at the track level", () => {
  test("a track's session that names no track reads its own track's pack", async () => {
    const { call, data } = await tracked();

    const pack = await call("context_pack", { sessionId: data, level: "track" });

    expect(pack.isError).toBe(false);
    expect(pack.structured["parts"]).toMatchObject({ track: "data", branch: "track/data" });
  });

  test("an operator session that names no track is told it has none", async () => {
    const { call, operator } = await tracked();

    const refused = await call("context_pack", { sessionId: operator, level: "track" });

    expect(refused.isError).toBe(true);
    expect(refused.text).toBe("a track pack needs the track: this session is an operator's, on main; give track");
  });

  test("a track named with no session reads that track, and neither is refused as before", async () => {
    const { call } = await tracked();

    const named = await call("context_pack", { level: "track", track: "engine" });
    const neither = await call("context_pack", { level: "track" });

    expect(named.structured["parts"]).toMatchObject({ track: "engine" });
    expect(neither.text).toBe("a track pack needs the track");
  });

  test("a track named by a session reads the named track", async () => {
    const { call, data } = await tracked();

    const pack = await call("context_pack", { sessionId: data, level: "track", track: "engine" });

    expect(pack.structured["parts"]).toMatchObject({ track: "engine" });
  });
});
