import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { describe, expect, test } from "vitest";
import { TallyError, initRecords, openRepo, type Config, type Repo } from "@tally/core";
import { Watcher, problemLine } from "../src/watcher.ts";
import { makeRepo, sh } from "../../core/tests/support/repo.ts";

const PATIENCE_MS = 15_000;
const STEP_MS = 20;
const MOST_LINE = 500;

const config: Config = {
  schema: 1, name: "Test", mainBranch: "main", docsDir: "docs", tracks: [], stages: [],
  commands: { test: ["true"], env: {}, unset: [] }, fingerprint: { paths: ["src"], exclude: [] },
  identity: { name: "t", email: "t@example.com" }, records: { dir: "docs/records", commitPrefix: "records:", commit: false }, locks: [],
};

async function brokenLedger(): Promise<{ repo: Repo; ledger: string; good: string }> {
  const made = await makeRepo();
  await initRecords(made.root, config, (await made.head()).slice(0, 7));
  await sh(made.root, ["add", "-A"]);
  await sh(made.root, ["commit", "-q", "-m", "records: init"]);
  const repo = await openRepo(made.root);
  const ledger = join(repo.recordsDir, "ledger.json");
  const good = await readFile(ledger, "utf8");
  await writeFile(ledger, "{ not json");
  return { repo: { ...repo, name: "alpha" }, ledger, good };
}

async function until(done: () => boolean): Promise<void> {
  const deadline = Date.now() + PATIENCE_MS;
  while (!done() && Date.now() < deadline) await delay(STEP_MS);
}

describe("the watcher's lines in the service's output", () => {
  test("a problem that stands for three ticks writes one line, naming the repository, and its end writes one more", async () => {
    const { repo, ledger, good } = await brokenLedger();
    const lines: string[] = [];
    let ticks = 0;
    const watcher = new Watcher(() => {
      ticks += 1;
      return Promise.resolve(repo);
    }, { intervalMs: STEP_MS, log: (line) => lines.push(line), pickUp: async () => ({ recorded: [], commit: null, left: 0, more: false, problems: [] }) });

    watcher.start();
    await until(() => ticks >= 4 && watcher.lastFailure !== undefined);
    const whileBroken = [...lines];
    await writeFile(ledger, good);
    await until(() => watcher.lastFailure === undefined && lines.length > whileBroken.length);
    const seen = ticks;
    await until(() => ticks >= seen + 3);
    await watcher.stop();

    expect(whileBroken).toEqual([expect.stringMatching(/^tally: a problem in alpha: .*not valid JSON/)]);
    expect(lines).toEqual([...whileBroken, "tally: alpha has no problem now"]);
  });

  test("names the repository it was given when the repository cannot be read at all", async () => {
    const lines: string[] = [];
    const watcher = new Watcher(() => Promise.reject(new TallyError("no repository is listed as beta")), { intervalMs: STEP_MS, log: (line) => lines.push(line), name: "beta" });

    watcher.start();
    await until(() => lines.length > 0);
    await watcher.stop();

    expect(lines).toEqual(["tally: a problem in beta: no repository is listed as beta"]);
  });

  test("a line is at most 500 characters", () => {
    const line = problemLine("alpha", "x".repeat(2 * MOST_LINE));

    expect(line).toHaveLength(MOST_LINE);
    expect(line.startsWith("tally: a problem in alpha: xxx")).toBe(true);
  });
});
