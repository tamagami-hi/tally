import { afterEach, describe, expect, test, vi } from "vitest";
import { service } from "./support/service.ts";
import { bareSurface, type Surface } from "./support/wire.ts";

const WHOLE: Surface = { tools: 81, characters: 79_891, sha256: "4bc6590a35ac76c02cd98a4b9c0e22a04fab9fab824c7e17d6ddee939a21f120" };
const BUILDER: Surface = { tools: 27, characters: 26_867, sha256: "d2756630445ddedcbec410aa2dfe05af8f14060702209a20ae6b5f673805a5f4" };
const REVIEWER: Surface = { tools: 15, characters: 18_094, sha256: "c4af8df574faa3746d58091ce079f9ccb4e7904e5d5bb0522ceb36685bb3aa46" };
const WHERE_NO_COMMAND_RUNS: Surface = { tools: 80, characters: 78_581, sha256: "a04b78d3ea4e9acc51853237d06ae0ca1a951eb086c64c24e94b9d51c4ab9579" };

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
