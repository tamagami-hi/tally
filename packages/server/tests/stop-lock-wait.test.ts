import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, test, vi } from "vitest";
import { startService } from "../src/serve.ts";
import { BARE_HEADERS } from "./support/wire.ts";
import { REVISIONS, type Revision } from "./support/revisions.ts";
import { addRepo } from "../../core/src/repos/list.ts";
import { Repos } from "../../core/src/repos/repos.ts";
import { listLocks, releaseLock } from "../../core/src/state/locks.ts";
import { getSession } from "../../core/src/state/sessions.ts";
import { tmpDir } from "../../core/tests/support/tmp.ts";
import { makeTracked } from "../../core/tests/support/tracked.ts";
import { newerInit } from "../../mcp/tests/support/newer.ts";

const SHORT_GRACE_MS = 400;
const MARGIN_MS = 2_000;
const WAITING_MS = 500;
const AFTER_MS = 800;

afterEach(() => {
  vi.restoreAllMocks();
});

function init(revision: Revision, name: string, args: Record<string, unknown>): RequestInit {
  if (revision === "2026-07-28") return newerInit("tools/call", { name, arguments: args });
  return { method: "POST", headers: BARE_HEADERS, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) };
}

async function serving(revision: Revision) {
  const home = await tmpDir("tally-home-");
  const tracked = await makeTracked();
  await addRepo(home, { root: tracked.root, name: "alpha" });
  const running = await startService({ home, workspace: await tmpDir("tally-workspace-"), port: 0, host: "127.0.0.1", webDir: tracked.root, intervalMs: 50, stopGraceMs: SHORT_GRACE_MS });
  const call = (name: string, args: Record<string, unknown>): Promise<Response> => fetch(new URL("mcp", running.url), init(revision, name, args));
  const open = async (worktree: string, agent: string): Promise<string> => ((await (await call("session_open", { worktree, agent })).json()) as { result: { structuredContent: { id: string } } }).result.structuredContent.id;
  const repo = await new Repos(home).get("alpha");
  return { running, tracked, call, open, repo };
}

describe.each(REVISIONS)("a lock_acquire waiting when the service stops, on %s", (revision) => {
  test("does not hold the stop past its grace, the log names it, and it takes no lock once the stop has ended it", async () => {
    const { running, tracked, call, open, repo } = await serving(revision);
    const data = await open(tracked.trees["data"]!, "a");
    const engine = await open(tracked.trees["engine"]!, "b");
    await call("lock_acquire", { sessionId: data, name: "evidence", note: "B2" });
    const said: string[] = [];
    vi.spyOn(process.stderr, "write").mockImplementation((chunk: string | Uint8Array) => {
      said.push(String(chunk));
      return true;
    });
    const waiting = call("lock_acquire", { sessionId: engine, name: "evidence", note: "T9", wait: 30 }).catch(() => undefined);
    await delay(WAITING_MS);

    const started = Date.now();
    await running.close();
    const tookMs = Date.now() - started;
    await waiting;
    await releaseLock(repo, await getSession(repo, data), "evidence");
    await delay(AFTER_MS);

    expect(tookMs).toBeLessThan(SHORT_GRACE_MS + MARGIN_MS);
    expect(said.filter((line) => line.includes("lock_acquire"))).toHaveLength(1);
    expect(await listLocks(repo)).toEqual([]);
  });
});
