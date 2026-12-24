import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { fingerprint, snapshot } from "../src/watcher.ts";
import { openRepo } from "../../core/src/store/records.ts";
import { beatAt, joined, nowSeconds, step, type LineBench } from "../../core/tests/support/line-sh.ts";
import { lineBench } from "../../core/tests/support/line-sh.ts";
import { lineFolder } from "../../core/src/land/line-shell.ts";
import { makeTracked } from "../../core/tests/support/tracked.ts";

async function lined() {
  const made = await makeTracked();
  const path = join(made.root, "docs", "records", "config.json");
  const config = JSON.parse(await readFile(path, "utf8")) as { commands: Record<string, unknown> };
  await writeFile(path, `${JSON.stringify({ ...config, commands: { ...config.commands, lines: [{ name: "build", places: 1, kinds: ["green"] }] } })}\n`);
  const bench: LineBench = { ...(await lineBench(1)), dir: lineFolder(made.root, "build") };
  return { repo: await openRepo(made.root), bench };
}

describe("the board's snapshot and the build lines", () => {
  test("holds the lines in its live state where the config names one, and none where it does not", async () => {
    const { repo, bench } = await lined();
    const holder = await joined(bench, { track: "data" });
    await step(bench, { ticket: holder }, "line_try");

    const { state } = await snapshot(repo);
    const bare = await snapshot((await makeTracked()).repo);

    expect(state.lines).toMatchObject([{ name: "build", held: [{ place: 1, track: "data", kind: "green" }], waiting: 0 }]);
    expect(Object.hasOwn(bare.state, "lines")).toBe(false);
  });

  test("its fingerprint moves when a place is taken or a waiter comes, and not with a beat", async () => {
    const { repo, bench } = await lined();
    const empty = await fingerprint(repo);
    const holder = await joined(bench, { track: "data" });
    const waiting = await fingerprint(repo);
    await step(bench, { ticket: holder }, "line_try");
    const held = await fingerprint(repo);
    await beatAt(bench, holder, nowSeconds() + 1);

    expect(new Set([empty, waiting, held]).size).toBe(3);
    expect(await fingerprint(repo)).toBe(held);
  });
});
