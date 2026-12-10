import { afterEach, describe, expect, test, vi } from "vitest";
import { service } from "./support/service.ts";
import { answerOf, bareCall, bareSurface, newerClient, refusalOf } from "./support/wire.ts";

const REMOVED = ["docs_list", "docs_read", "docs_search", "buildlog_render", "checks_get", "question_edit", "checks_set"];

afterEach(() => {
  vi.unstubAllEnvs();
});

const namesAt = async (app: Awaited<ReturnType<typeof service>>["app"], path: string): Promise<string[]> => {
  const answer = await answerOf(await app.request(path, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) }));
  return (answer.result?.tools ?? []).map((tool) => tool.name);
};

describe("a tool 0.10.0 removed from the list", () => {
  test("is the SDK's protocol error for an unknown tool on 2025-11-25", async () => {
    const { app } = await service();

    const answer = await answerOf(await bareCall(app, "/mcp", "docs_read", { path: "README.md" }));

    expect(answer.result).toBeUndefined();
    expect(answer.error).toEqual({ code: -32602, message: "Tool docs_read not found" });
  });

  test("is the SDK's protocol error for an unknown tool on 2026-07-28", async () => {
    const { app } = await service();
    const client = await newerClient(app, "/mcp");

    expect(await refusalOf(client, "docs_read", { path: "README.md" })).toEqual({ isError: true, text: "Tool docs_read not found", code: -32602 });
    await client.close();
  });

  test("is in no list, where commands run or not, and evidence_run is listed only where commands run", async () => {
    const { app } = await service();
    const where = await namesAt(app, "/mcp");
    vi.stubEnv("TALLY_COMMANDS", "agent");
    const agent = await service();
    const none = await namesAt(agent.app, "/mcp");

    expect(where.filter((name) => REMOVED.includes(name))).toEqual([]);
    expect(none.filter((name) => REMOVED.includes(name))).toEqual([]);
    expect(where).toContain("evidence_run");
    expect(none).not.toContain("evidence_run");
    expect((await bareSurface(app, "/mcp")).tools).toBe(where.length);
  });
});

describe("checks_set, which 0.12.0 removed from the list", () => {
  test("is the SDK's protocol error for an unknown tool on 2025-11-25 and on 2026-07-28", async () => {
    const { app } = await service();
    const client = await newerClient(app, "/mcp");

    const older = await answerOf(await bareCall(app, "/mcp", "checks_set", { sessionId: "s", record: {} }));

    expect(older.result).toBeUndefined();
    expect(older.error).toEqual({ code: -32602, message: "Tool checks_set not found" });
    expect(await refusalOf(client, "checks_set", { sessionId: "s", record: {} })).toEqual({ isError: true, text: "Tool checks_set not found", code: -32602 });
    await client.close();
  });
});
