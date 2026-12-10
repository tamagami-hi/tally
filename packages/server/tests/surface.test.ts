import { afterEach, describe, expect, test, vi } from "vitest";
import { service } from "./support/service.ts";
import { bareSurface, type Surface } from "./support/wire.ts";

const WHOLE: Surface = { tools: 75, characters: 76_581, sha256: "08106b22276767694187a382e3b08dbafca5558ae11877b5f2e610a8fb591a49" };
const BUILDER: Surface = { tools: 27, characters: 26_867, sha256: "d2756630445ddedcbec410aa2dfe05af8f14060702209a20ae6b5f673805a5f4" };
const REVIEWER: Surface = { tools: 15, characters: 18_238, sha256: "583a4d06d9a1e9108334218c38e0494f1aa9971662bc410760c09faea1200e29" };
const WHERE_NO_COMMAND_RUNS: Surface = { tools: 73, characters: 73_885, sha256: "d46495bdeafe87cd63e9e895e9a7f058df1eebce26de97eea119c93f1b2e3280" };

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
