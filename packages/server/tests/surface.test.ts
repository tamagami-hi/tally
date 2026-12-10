import { afterEach, describe, expect, test, vi } from "vitest";
import { service } from "./support/service.ts";
import { bareSurface, type Surface } from "./support/wire.ts";

const WHOLE: Surface = { tools: 73, characters: 73_795, sha256: "287afd0c7f780ff8dad73e3675aef869dd43829498e78a9fba36cce34b0813a7" };
const BUILDER: Surface = { tools: 27, characters: 26_877, sha256: "9758e44a3eade02d04d6ba1d62a34d4a757ceba73c8b5dbc3f334ab8a5bb1883" };
const REVIEWER: Surface = { tools: 15, characters: 18_252, sha256: "5a835fb33f36c555198f32601d5e6faf71f5e74959c03c62162ef1e8e1d98270" };
const WHERE_NO_COMMAND_RUNS: Surface = { tools: 71, characters: 71_099, sha256: "7c0f2d4369323e9c3abd7b7525dda63d0ca8527f6525a285aaa690733bfd044a" };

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
