import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { describe, expect, test } from "vitest";
import { Usage, USAGE_FILE } from "../../core/src/usage/counts.ts";
import { openRepo } from "../../core/src/store/records.ts";
import { landingFixture } from "../../core/tests/support/landing.ts";
import { sh } from "../../core/tests/support/repo.ts";
import { makeTracked } from "../../core/tests/support/tracked.ts";
import { tmpDir } from "../../core/tests/support/tmp.ts";
import { DECORATORS } from "../src/decorate.ts";
import { createTallyServer, usageNow } from "../src/server.ts";


const REFUSED_TO_BUILDER = "a builder does not land in this repository (roles.builder.lands is false): The coordinator lands this track after review, so the builder's work ends at its hand-off. Write it with handoff_write, then session_close.";

async function landingCounted() {
  const fixture = await landingFixture("true");
  const path = join(fixture.root, "docs/records/config.json");
  await writeFile(path, JSON.stringify({ ...JSON.parse(await readFile(path, "utf8")), roles: { builder: { lands: false } } }));
  await sh(fixture.root, ["commit", "-q", "-am", "records: who lands"]);
  const usage = await Usage.open(join(await tmpDir("tally-usage-"), USAGE_FILE), "0.10.1");
  const server = createTallyServer(await openRepo(fixture.root), DECORATORS, "service", usage, "builder");
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(clientSide);
  return { usage, tree: fixture.tree, call: async (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args }) };
}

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
  test("is the refusal as tally answered it, naming the lock and the holder's note, with no session id in it, and the ranking carries it", async () => {
    const { usage, call, open, trees } = await counting();
    const data = await open(trees["data"]!, "a");
    const engine = await open(trees["engine"]!, "b");
    await call("lock_acquire", { sessionId: data, name: "evidence", note: "B2 measurements" });

    await call("lock_acquire", { sessionId: engine, name: "evidence", note: "T9" });
    const kept = usage.snapshot().tools["lock_acquire"]?.lastRefused;
    const ranked = usageNow(usage, "service").tools.find((tool) => tool.name === "lock_acquire");

    expect(kept?.text).toMatch(/^'evidence' is held by a \(session <session>, track data\) since .*: B2 measurements$/);
    expect(ranked?.lastRefused).toEqual(kept);
  });

  test("masks the session id in the refusal of a call on a session that was closed", async () => {
    const { usage, call, open, trees } = await counting();
    const data = await open(trees["data"]!, "a");
    await call("session_close", { sessionId: data });

    const refused = await call("task_claim", { sessionId: data, milestone: "B2", task: "4 manifest" });
    const kept = usage.snapshot().tools["task_claim"]?.lastRefused;

    expect(JSON.stringify(refused.content)).toContain(`session ${data} (a on data) was closed at `);
    expect(kept?.text).toMatch(/^session <session> \(a on data\) was closed at \d{4}-\d\d-\d\d \d\d:\d\d UTC; open a new one with session_open$/);
    expect(kept?.text).not.toContain(data);
  });

  test("keeps the refusal's words unchanged when the call gave a one-letter argument", async () => {
    const { usage, call, tree } = await landingCounted();
    const builder = (await call("session_open", { worktree: tree, agent: "a" })).structuredContent?.["id"] as string;

    await call("land_start", { sessionId: builder, files: ["a"], message: "a" });

    expect(usage.snapshot().tools["land_start"]?.lastRefused?.text).toBe(REFUSED_TO_BUILDER.slice(0, 200));
  });

  test("leaves no session id in the usage file after a refusal that named the holder's, from a call that gave the caller's", async () => {
    const { usage, call, open, trees } = await counting();
    const data = await open(trees["data"]!, "a");
    const engine = await open(trees["engine"]!, "b");
    await call("lock_acquire", { sessionId: data, name: "evidence", note: "B2" });

    await call("lock_acquire", { sessionId: engine, name: "evidence", note: "T9" });
    await usage.flush();
    const written = await readFile(usage.path, "utf8");

    expect(written).toContain("held by a");
    expect(written).not.toContain(data);
    expect(written).not.toContain(engine);
  });
});
