import { afterEach, describe, expect, test, vi } from "vitest";
import { service } from "./support/service.ts";
import { bareSurface, type Surface } from "./support/wire.ts";

const WHOLE: Surface = { tools: 73, characters: 74_703, sha256: "46a57d78975a89707b49b34afc4c89d75cc491a9cef7fa3fbbc2c74a01874629" };
const BUILDER: Surface = { tools: 27, characters: 27_283, sha256: "1e7bbc8264b4385eac2a8d26c9b5a43da8ccebb9bd1f6d35432aef1c6f1d53c4" };
const REVIEWER: Surface = { tools: 15, characters: 18_535, sha256: "fd983040f76e7999ff9da084d0450e0630152a4ee5483b7713bb40cf6c46bdd0" };
const WHERE_NO_COMMAND_RUNS: Surface = { tools: 71, characters: 71_932, sha256: "ce3ec5bbf56e6c8c0ad271a60dd39fa31added42d83eba8a9cc98d81b95ec5e0" };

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
