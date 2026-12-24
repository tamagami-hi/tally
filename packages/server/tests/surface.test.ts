import { afterEach, describe, expect, test, vi } from "vitest";
import { service } from "./support/service.ts";
import { bareSurface, type Surface } from "./support/wire.ts";

const WHOLE: Surface = { tools: 73, characters: 74_706, sha256: "9bb3010e7c279867b8b6fa6ee21dd335ef49d2c656d4fd23321869b3672377ef" };
const BUILDER: Surface = { tools: 27, characters: 27_313, sha256: "decb9fee028efd1da3c9febaea9390be2baa08ca558628d92fe204206e672bc0" };
const REVIEWER: Surface = { tools: 15, characters: 18_535, sha256: "fd983040f76e7999ff9da084d0450e0630152a4ee5483b7713bb40cf6c46bdd0" };
const WHERE_NO_COMMAND_RUNS: Surface = { tools: 71, characters: 71_935, sha256: "b4955948a11e28a59bba27a5bc0525c5ba52c06258102671140ac410b18219b3" };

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
