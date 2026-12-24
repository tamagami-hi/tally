import { afterEach, describe, expect, test, vi } from "vitest";
import { service } from "./support/service.ts";
import { bareSurface, type Surface } from "./support/wire.ts";

const WHOLE: Surface = { tools: 70, characters: 73_170, sha256: "dd360e8a8d9c51f1d5ec198cca96d68fd4d49e1557b715f1d7574a9d970bf4fc" };
const BUILDER: Surface = { tools: 25, characters: 26_083, sha256: "98ecfb1fedc63d0d2f5975e2baa64a2917ca706975f0cc5b33ffdc834e00f775" };
const REVIEWER: Surface = { tools: 15, characters: 18_525, sha256: "7542a3410fa8def0422d50f5b44a14ea6dd38328a0450b7aacda30345c3c090e" };
const WHERE_NO_COMMAND_RUNS: Surface = { tools: 68, characters: 70_399, sha256: "330a510d414af2817cdcde6d34fb8dfa77c7d190e050e919b02b8a12ec3f61a8" };

const RECORDED: readonly (readonly [string, Surface])[] = [
  ["/mcp", WHOLE],
  ["/mcp/builder", BUILDER],
  ["/mcp/reviewer", REVIEWER],
  ["/r/alpha/mcp", WHOLE],
  ["/r/alpha/mcp/builder", BUILDER],
  ["/r/alpha/mcp/reviewer", REVIEWER],
];

const CHANGED = "the tool list changed: a change that is meant updates this fingerprint in the same commit, and the commit says why";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the tool list as this release gives it, read over the wire", () => {
  test.each(RECORDED)("is the same at %s", async (path, recorded) => {
    const { app } = await service();

    expect(await bareSurface(app, path), CHANGED).toEqual(recorded);
  });

  test("is the same where no command runs, at the whole address and at each role's", async () => {
    vi.stubEnv("TALLY_COMMANDS", "agent");
    const { app } = await service();

    expect(await bareSurface(app, "/mcp"), CHANGED).toEqual(WHERE_NO_COMMAND_RUNS);
    expect(await bareSurface(app, "/r/alpha/mcp"), CHANGED).toEqual(WHERE_NO_COMMAND_RUNS);
    expect(await bareSurface(app, "/mcp/builder"), CHANGED).toEqual(BUILDER);
    expect(await bareSurface(app, "/mcp/reviewer"), CHANGED).toEqual(REVIEWER);
  });
});
