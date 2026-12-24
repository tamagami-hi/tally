import { describe, expect, test } from "vitest";
import { makeTracked } from "../../core/tests/support/tracked.ts";
import { serving, sessionOn } from "./support/calling.ts";

const NO_PATHS = "api has no paths, so it may land any file; track_edit with addPaths gives it paths";

describe("track_open's notice", () => {
  test("a track opened with no paths is told it may land any file and how to give it paths", async () => {
    const { repo, root } = await makeTracked();
    const call = await serving(repo);
    const operator = await sessionOn(call, root, "op");

    const opened = await call("track_open", { sessionId: operator, name: "api", purpose: "the API" });

    expect(opened.isError, opened.text).toBe(false);
    expect(opened.structured["notice"]).toBe(NO_PATHS);
  });

  test("a track opened with paths has no notice", async () => {
    const { repo, root } = await makeTracked();
    const call = await serving(repo);
    const operator = await sessionOn(call, root, "op");

    const opened = await call("track_open", { sessionId: operator, name: "api", purpose: "the API", paths: ["src/api"] });

    expect(opened.isError, opened.text).toBe(false);
    expect(opened.structured["notice"]).toBeUndefined();
  });
});
