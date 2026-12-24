import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { describe, expect, test } from "vitest";
import { ticketFiles } from "../../core/src/land/wait-script.ts";
import { edit } from "../../core/tests/support/landing.ts";
import { landing, ready } from "../../core/tests/support/queue.ts";
import { joinQueue } from "../../core/src/land/queue.ts";
import { advance } from "../../core/src/land/turn.ts";
import { DECORATORS } from "../src/decorate.ts";
import { createTallyServer } from "../src/server.ts";
import type { Repo } from "../../core/src/store/records.ts";

type Call = (name: string, args?: Record<string, unknown>) => Promise<Record<string, unknown>>;

async function serving(repo: Repo, moving: boolean): Promise<Call> {
  const server = createTallyServer(repo, DECORATORS, "service", undefined, undefined, moving);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(clientSide);
  return async (name, args = {}) => ((await client.callTool({ name, arguments: args })).structuredContent ?? {}) as Record<string, unknown>;
}

async function behindAnother() {
  const q = await ready();
  await edit(q.engine.tree, "src/e.rs");
  await joinQueue(q.repo, q.engine.session, landing(["src/e.rs"]));
  await advance(q.repo);
  await edit(q.tree, "src/a.rs");
  return q;
}

describe("land_start's run", () => {
  test("where the queue moves by itself, is the ticket's waiting script at queued, written before the answer", async () => {
    const q = await behindAnother();
    const call = await serving(q.repo, true);

    const started = await call("land_start", { sessionId: q.session.id, files: ["src/a.rs"], message: "feat: a\n" });

    expect(started["state"]).toBe("queued");
    expect(started["run"]).toBe(`sh ${ticketFiles(q.tree, String(started["ticket"])).script}`);
    expect((started["ahead"] as { running?: string }[])[0]?.running).toMatch(/^its script has not started, \d+ min$/);
    expect((await call("land_wait", { sessionId: q.session.id, ticket: started["ticket"], seconds: 1 }))["run"]).toBe(started["run"]);
  });

  test("on the server over stdio, which has no tick, is not answered at queued", async () => {
    const q = await behindAnother();
    const call = await serving(q.repo, false);

    const started = await call("land_start", { sessionId: q.session.id, files: ["src/a.rs"], message: "feat: a\n" });

    expect(started["state"]).toBe("queued");
    expect(started["run"]).toBeUndefined();
  });
});
