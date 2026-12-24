import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { writeRunner } from "../../core/src/land/runner.ts";
import { openRepo } from "../../core/src/store/records.ts";
import { FAST } from "../../core/tests/support/line-sh.ts";
import { holding, isThere, release, startRun, until } from "../../core/tests/support/running.ts";
import { makeTracked } from "../../core/tests/support/tracked.ts";
import { serving } from "./support/calling.ts";

const LIMIT_MS = 60_000;

async function withLinesOnDisk(lines: unknown) {
  const made = await makeTracked();
  const path = join(made.root, "docs", "records", "config.json");
  const config = JSON.parse(await readFile(path, "utf8")) as { commands: Record<string, unknown> };
  await writeFile(path, `${JSON.stringify({ ...config, commands: { ...config.commands, lines } }, null, 2)}\n`);
  const repo = await openRepo(made.root);
  return { ...made, repo, call: await serving(repo) };
}

describe("board_get's lines", () => {
  test("names who holds each place and how many wait, while a run holds one, and fields selects it", async () => {
    const { repo, root, trees, call } = await withLinesOnDisk([{ name: "build", places: 1, kinds: ["green"] }]);
    const tree = trees["data"] ?? "";
    await writeRunner(repo, tree, "data", { timing: FAST });
    const run = startRun(tree, ["green", "--task", "B2:4 manifest", "--", ...holding(join(root, "held"), join(root, "go"))]);
    await until(() => isThere(join(root, "held")), "the run to take its place");

    const whole = await call("board_get", { rows: "open" });
    const only = await call("board_get", { fields: ["lines"] });
    await release(join(root, "go"));
    await run.done;

    expect(whole.structured["lines"]).toMatchObject([{ name: "build", places: 1, waiting: 0, held: [{ place: 1, track: "data", kind: "green", quiet: false }] }]);
    expect(Object.keys(only.structured)).toEqual(["lines"]);
  }, LIMIT_MS);

  test("is no key at all for a repository whose config names no line", async () => {
    const made = await makeTracked();
    const call = await serving(made.repo);

    const board = await call("board_get", {});

    expect(Object.hasOwn(board.structured, "lines")).toBe(false);
  });
});
