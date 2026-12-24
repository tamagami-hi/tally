import { afterEach, describe, expect, test, vi } from "vitest";
import { service } from "./support/service.ts";
import { bareSurface, type Surface } from "./support/wire.ts";

const WHOLE: Surface = { tools: 73, characters: 74_288, sha256: "e02440cc28e1000e02cdb42834df6d69d4317ca0da3478c35cd54501a5a46c11" };
const BUILDER: Surface = { tools: 27, characters: 27_030, sha256: "00a2286bba9e11de65f2a7f866a093f397ff60445784db3ef4ca36a336e8fc85" };
const REVIEWER: Surface = { tools: 15, characters: 18_282, sha256: "fee510343c97e0e580c9d84c61b9a8f744c74347dc722ba7a87700d4b6ab4618" };
const WHERE_NO_COMMAND_RUNS: Surface = { tools: 71, characters: 71_517, sha256: "d082461cec35e0f689d321b9643e6f712f21679ab4f55f36f9ccd8718e459829" };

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
