import { afterEach, describe, expect, test, vi } from "vitest";
import { service } from "./support/service.ts";
import { bareSurface, type Surface } from "./support/wire.ts";

const WHOLE: Surface = { tools: 73, characters: 73_886, sha256: "8b1bd47ce222d822c9025a0cf4e524676ad08d3d3af018f506ff32ba2e3e7803" };
const BUILDER: Surface = { tools: 27, characters: 26_928, sha256: "53e6383cc282cb1b0742d9e947c43e5db9ec06593259584604b080cb8cca6ff1" };
const REVIEWER: Surface = { tools: 15, characters: 18_252, sha256: "5a835fb33f36c555198f32601d5e6faf71f5e74959c03c62162ef1e8e1d98270" };
const WHERE_NO_COMMAND_RUNS: Surface = { tools: 71, characters: 71_190, sha256: "bdec70721e5c16bec7535542110a06a39a952e865f31aa9d153baa633a21f1bb" };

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
