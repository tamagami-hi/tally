import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, test } from "vitest";
import { startService, type Running } from "../src/serve.ts";
import { BARE_HEADERS } from "./support/wire.ts";
import { REVISIONS, type Revision } from "./support/revisions.ts";
import { writeRunner } from "../../core/src/land/runner.ts";
import { addRepo } from "../../core/src/repos/list.ts";
import { Repos } from "../../core/src/repos/repos.ts";
import { FAST } from "../../core/tests/support/line-sh.ts";
import { holding, isThere, lineTickets, release, startRun, until } from "../../core/tests/support/running.ts";
import { tmpDir } from "../../core/tests/support/tmp.ts";
import { makeTracked } from "../../core/tests/support/tracked.ts";
import { newerInit } from "../../mcp/tests/support/newer.ts";

const LIMIT_MS = 60_000;
const GIVES_UP_MS = 800;
const LEAVES_WITHIN_MS = 8_000;
const running: Running[] = [];

afterEach(async () => {
  while (running.length > 0) await running.pop()?.close();
});

function init(revision: Revision, name: string, args: Record<string, unknown>, signal?: AbortSignal): RequestInit {
  if (revision === "2026-07-28") return newerInit("tools/call", { name, arguments: args }, signal);
  return { method: "POST", headers: BARE_HEADERS, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }), ...(signal === undefined ? {} : { signal }) };
}

async function recordsOf(root: string, task: string): Promise<unknown[]> {
  const file = await readFile(join(root, "docs", "records", "evidence", "B2.json"), "utf8").catch(() => "{\"records\": []}");
  return (JSON.parse(file) as { records: { task: string }[] }).records.filter((record) => record.task === task);
}

async function serving(revision: Revision, lines: unknown) {
  const home = await tmpDir("tally-home-");
  const tracked = await makeTracked();
  const path = join(tracked.root, "docs", "records", "config.json");
  const config = JSON.parse(await readFile(path, "utf8")) as { commands: Record<string, unknown> };
  await writeFile(path, `${JSON.stringify({ ...config, commands: { ...config.commands, lines } })}\n`);
  await addRepo(home, { root: tracked.root, name: "alpha" });
  const service = await startService({ home, workspace: await tmpDir("tally-workspace-"), port: 0, host: "127.0.0.1", webDir: tracked.root, intervalMs: 50 });
  running.push(service);
  const repo = await new Repos(home).get("alpha");
  const call = (name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<Response> => fetch(new URL("mcp", service.url), init(revision, name, args, signal));
  const data = ((await (await call("session_open", { worktree: tracked.trees["data"], agent: "a" })).json()) as { result: { structuredContent: { id: string } } }).result.structuredContent.id;
  return { tracked, repo, call, data };
}

async function within(ms: number, seen: () => Promise<boolean>): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await seen()) return true;
    await delay(100);
  }
  return seen();
}

describe.each(REVISIONS)("evidence_run whose client gives up while it waits in the line, on %s", (revision) => {
  test("leaves the line, so its ticket goes and the holder keeps its place", async () => {
    const { tracked, repo, call, data } = await serving(revision, [{ name: "build", places: 1, kinds: ["green"] }]);
    const engine = tracked.trees["engine"] ?? "";
    await writeRunner(repo, engine, "engine", { timing: FAST });
    const holder = startRun(engine, ["green", "--task", "B2:T9 store", "--", ...holding(join(tracked.root, "held"), join(tracked.root, "go"))]);
    await until(() => isThere(join(tracked.root, "held")), "the holder to take the place");

    await call("evidence_run", { sessionId: data, milestone: "B2", task: "4 manifest", kind: "green", command: ["sh", "-c", "true"] }, AbortSignal.timeout(GIVES_UP_MS)).catch((error: unknown) => error);
    const left = await within(LEAVES_WITHIN_MS, async () => (await lineTickets(tracked.root)).length === 1);
    await release(join(tracked.root, "go"));
    await holder.done;

    await until(async () => (await lineTickets(tracked.root)).length === 0, "the line to empty");

    expect(left).toBe(true);
    expect(await recordsOf(tracked.root, "4 manifest")).toEqual([]);
  }, LIMIT_MS);

  test("a call given up after its command has started is still recorded", async () => {
    const { tracked, call, data } = await serving(revision, [{ name: "build", places: 1, kinds: ["green"] }]);

    await call("evidence_run", { sessionId: data, milestone: "B2", task: "4 manifest", kind: "green", command: ["sh", "-c", "sleep 2"] }, AbortSignal.timeout(GIVES_UP_MS)).catch((error: unknown) => error);
    await until(async () => (await recordsOf(tracked.root, "4 manifest")).length === 1, "the run to be recorded");

    expect(await lineTickets(tracked.root)).toEqual([]);
  }, LIMIT_MS);
});
