import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, test, vi } from "vitest";
import { startService, type Running } from "../src/serve.ts";
import { BARE_HEADERS } from "./support/wire.ts";
import { REVISIONS, type Revision } from "./support/revisions.ts";
import { addRepo } from "../../core/src/repos/list.ts";
import { Repos } from "../../core/src/repos/repos.ts";
import { tmpDir } from "../../core/tests/support/tmp.ts";
import { commitOn } from "../../core/tests/support/landing.ts";
import { makeTracked } from "../../core/tests/support/tracked.ts";
import { newerInit } from "../../mcp/tests/support/newer.ts";

const GIVES_UP_MS = 500;
const AFTER_MS = 1_000;
const LAND_WAIT_SECONDS = 2;

const running: Running[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  while (running.length > 0) await running.pop()?.close();
});

function init(revision: Revision, name: string, args: Record<string, unknown>, signal?: AbortSignal): RequestInit {
  if (revision === "2026-07-28") return newerInit("tools/call", { name, arguments: args }, signal);
  return { method: "POST", headers: BARE_HEADERS, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }), ...(signal === undefined ? {} : { signal }) };
}

async function serving(revision: Revision) {
  const home = await tmpDir("tally-home-");
  const tracked = await makeTracked();
  await addRepo(home, { root: tracked.root, name: "alpha" });
  const service = await startService({ home, workspace: await tmpDir("tally-workspace-"), port: 0, host: "127.0.0.1", webDir: tracked.root, intervalMs: 50 });
  running.push(service);
  const call = (name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<Response> => fetch(new URL("mcp", service.url), init(revision, name, args, signal));
  const open = async (worktree: string, agent: string): Promise<string> => ((await (await call("session_open", { worktree, agent })).json()) as { result: { structuredContent: { id: string } } }).result.structuredContent.id;
  return { tracked, call, open, repo: await new Repos(home).get("alpha") };
}

describe.each(REVISIONS)("a call whose client gives up, on %s", (revision) => {
  test("a call its client does not give up on is answered as before", async () => {
    const { tracked, call, open } = await serving(revision);
    const holder = await open(tracked.trees["data"]!, "a");

    const answer = await call("task_claim", { sessionId: holder, milestone: "B2", task: "4 manifest" });

    expect(answer.status).toBe(200);
    expect(await answer.text()).toContain("4 manifest");
  });

  test("a land_wait its client gives up on leaves the queue as it was", async () => {
    const { tracked, call, open } = await serving(revision);
    const data = await open(tracked.trees["data"]!, "a");
    await commitOn(tracked.trees["data"]!, "src/a.rs", "feat(data): a");
    const ticket = (((await (await call("land_start", { sessionId: data })).json()) as { result: { structuredContent: { ticket: string; state: string } } }).result.structuredContent);

    await call("land_wait", { sessionId: data, ticket: ticket.ticket, after: "turn", seconds: LAND_WAIT_SECONDS }, AbortSignal.timeout(GIVES_UP_MS)).catch((error: unknown) => error);
    await delay(LAND_WAIT_SECONDS * 1_000 + AFTER_MS);
    const after = (((await (await call("land_wait", { sessionId: data, ticket: ticket.ticket, after: "turn", seconds: 1 })).json()) as { result: { structuredContent: { ticket: string; state: string } } }).result.structuredContent);

    expect(ticket.state).toBe("turn");
    expect(after).toMatchObject({ ticket: ticket.ticket, state: "turn" });
  });
});
