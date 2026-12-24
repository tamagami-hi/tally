import { describe, expect, test } from "vitest";
import { configureRepo } from "../../src/repos/configure.ts";
import { makeTracked } from "../support/tracked.ts";

const OPERATOR = { track: "main", agent: "operator" };

describe("repo_configure and the build lines", () => {
  test("takes a line whose kinds name landing", async () => {
    const { repo } = await makeTracked();

    const { config } = await configureRepo(repo, OPERATOR, { commands: { lines: [{ name: "build", places: 1, kinds: ["green", "landing"] }] } });

    expect(config.commands.lines).toEqual([{ name: "build", places: 1, kinds: ["green", "landing"] }]);
  });

  test("refuses commands.landing.line as a key the config has no place for", async () => {
    const { repo } = await makeTracked();

    const refused = configureRepo(repo, OPERATOR, { commands: { lines: [{ name: "build", places: 1, kinds: ["green"] }], landing: { line: "build" } } });

    await expect(refused).rejects.toThrow("the config has no place for 'commands.landing.line'");
  });
});
