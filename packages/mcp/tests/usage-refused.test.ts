import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { describe, expect, test } from "vitest";
import { Usage, USAGE_FILE } from "../../core/src/usage/counts.ts";
import { makeTracked } from "../../core/tests/support/tracked.ts";
import { tmpDir } from "../../core/tests/support/tmp.ts";
import { DECORATORS } from "../src/decorate.ts";
import { createTallyServer, usageNow } from "../src/server.ts";

const SECRET = "a-value-only-the-caller-knows";

async function counting() {
  const tracked = await makeTracked();
  const usage = await Usage.open(join(await tmpDir("tally-usage-"), USAGE_FILE), "0.10.0");
  const server = createTallyServer(tracked.repo, DECORATORS, "service", usage);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(clientSide);
  const call = async (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args });
  const open = async (worktree: string, agent: string): Promise<string> => (await call("session_open", { worktree, agent })).structuredContent?.["id"] as string;
  return { ...tracked, usage, call, open };
}

describe("the latest refusal in the count of calls", () => {
  test("says why lock_acquire was refused, with no session id in it, and the ranking carries it", async () => {
    const { usage, call, open, trees } = await counting();
    const data = await open(trees["data"]!, "a");
    const engine = await open(trees["engine"]!, "b");
    await call("lock_acquire", { sessionId: data, name: "evidence", note: "B2" });

    await call("lock_acquire", { sessionId: engine, name: "evidence", note: "T9" });
    const kept = usage.snapshot().tools["lock_acquire"]?.lastRefused;
    const ranked = usageNow(usage, "service").tools.find((tool) => tool.name === "lock_acquire");

    expect(kept?.text).toMatch(/^'<name>' is held by a \(session <session>, track data\) since .*: B2$/);
    expect(kept?.text).not.toContain(data);
    expect(ranked?.lastRefused).toEqual(kept);
  });

  test("keeps no argument the call gave, naming it by its parameter instead", async () => {
    const { usage, call, open, trees } = await counting();
    const data = await open(trees["data"]!, "a");

    await call("task_claim", { sessionId: data, milestone: SECRET, task: SECRET });
    await usage.flush();
    const text = usage.snapshot().tools["task_claim"]?.lastRefused?.text ?? "";

    expect(text).not.toBe("");
    expect(text).toContain("<milestone>");
    expect(await readFile(usage.path, "utf8")).not.toContain(SECRET);
  });
});
