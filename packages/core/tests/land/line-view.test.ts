import { mkdir, symlink } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { lineFolder } from "../../src/land/line-shell.ts";
import { linesPrint, readLines } from "../../src/land/line-view.ts";
import type { Line } from "../../src/schema/lines.ts";
import { beatAt, joined, lineBench, nowSeconds, step, type LineBench } from "../support/line-sh.ts";
import { tmpDir } from "../support/tmp.ts";

const GPU: Line = { name: "gpu-2", places: 2, kinds: ["build", "green"] };

async function benchAt(line: Line): Promise<{ bench: LineBench; repo: { root: string; config: { commands: { lines: Line[]; test: string[]; env: Record<string, string>; unset: string[] } } } }> {
  const root = await tmpDir("tally-view-");
  const bench = { ...(await lineBench(line.places)), dir: lineFolder(root, line.name) };
  return { bench, repo: { root, config: { commands: { lines: [line], test: ["true"], env: {}, unset: [] } } } };
}

const asRepo = (repo: Awaited<ReturnType<typeof benchAt>>["repo"]): Parameters<typeof readLines>[0] => repo as unknown as Parameters<typeof readLines>[0];

describe("the board's view of the build lines", () => {
  test("is left out for a repository whose config names no line", async () => {
    const root = await tmpDir("tally-view-");
    const repo = asRepo({ root, config: { commands: { test: ["true"], env: {}, unset: [] } } } as never);

    expect([await readLines(repo), await linesPrint(repo)]).toEqual([undefined, ""]);
  });

  test("says who holds each place, whole, and how many wait: a line name, a kind and a command with a space and a quote", async () => {
    const { bench, repo } = await benchAt(GPU);
    const holder = await joined(bench, { track: "api", kind: "build" }, ["sh", "-c", "echo 'a b' \"c\""]);
    await step(bench, { ticket: holder }, "line_try");
    await joined(bench, { track: "web" });

    const [line] = (await readLines(asRepo(repo))) ?? [];

    expect(line).toMatchObject({ name: "gpu-2", places: 2, waiting: 1, held: [{ place: 1, track: "api", kind: "build", command: "sh -c echo 'a b' \"c\"", quiet: false, ticket: holder }] });
    expect(line?.held[0]?.since).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(line?.held[0]?.pid).toBeGreaterThan(0);
  });

  test("says when a holder's beat has gone quiet, and counts no waiter whose beat has", async () => {
    const { bench, repo } = await benchAt(GPU);
    const holder = await joined(bench);
    await step(bench, { ticket: holder }, "line_try");
    await beatAt(bench, holder, nowSeconds() - 100);
    const gone = await joined(bench, { track: "web" });
    await beatAt(bench, gone, nowSeconds() - 100);

    const [line] = (await readLines(asRepo(repo))) ?? [];

    expect([line?.held[0]?.quiet, line?.waiting]).toEqual([true, 0]);
  });

  test("passes over a place whose holder is gone and the seized places", async () => {
    const { bench, repo } = await benchAt(GPU);
    await mkdir(join(bench.dir, "places"), { recursive: true });
    await symlink("../tickets/000000009-1-1/beat", join(bench.dir, "places", "1"));
    const holder = await joined(bench);
    await step(bench, { ticket: holder }, "line_claim 2 && line_seize 2");

    const [line] = (await readLines(asRepo(repo))) ?? [];

    expect(line?.held).toEqual([]);
  });

  test("its print moves when a place is taken or given back or a waiter comes, and not with a beat", async () => {
    const { bench, repo } = await benchAt(GPU);
    const empty = await linesPrint(asRepo(repo));
    const holder = await joined(bench);
    const waiting = await linesPrint(asRepo(repo));
    await step(bench, { ticket: holder }, "line_try");
    const held = await linesPrint(asRepo(repo));
    await beatAt(bench, holder, nowSeconds() + 1);
    const beaten = await linesPrint(asRepo(repo));
    await step(bench, { ticket: holder }, "line_release");

    expect(new Set([empty, waiting, held]).size).toBe(3);
    expect(beaten).toBe(held);
    expect(await linesPrint(asRepo(repo))).toBe(empty);
  });
});
