import { afterEach, describe, expect, test, vi } from "vitest";
import { service } from "./support/service.ts";
import { bareSurface, type Surface } from "./support/wire.ts";

const WHOLE: Surface = { tools: 73, characters: 73_835, sha256: "d05070d9644e0609c79fe21a8862fdb981248926f13fd82a09af26d66c002399" };
const BUILDER: Surface = { tools: 27, characters: 26_877, sha256: "9758e44a3eade02d04d6ba1d62a34d4a757ceba73c8b5dbc3f334ab8a5bb1883" };
const REVIEWER: Surface = { tools: 15, characters: 18_252, sha256: "5a835fb33f36c555198f32601d5e6faf71f5e74959c03c62162ef1e8e1d98270" };
const WHERE_NO_COMMAND_RUNS: Surface = { tools: 71, characters: 71_139, sha256: "a455369cb5d194d99bd8fb6dcb1bc6277882c970a25d3f32a7a48b62edfa80ee" };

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
