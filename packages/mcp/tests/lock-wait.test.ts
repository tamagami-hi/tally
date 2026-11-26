import { setTimeout as delay } from "node:timers/promises";
import { describe, expect, test } from "vitest";
import { makeTracked } from "../../core/tests/support/tracked.ts";
import { connect, opened } from "./support/connect.ts";

async function held() {
  const { repo, trees } = await makeTracked();
  const { call, client } = await connect(repo);
  const data = await opened(call, trees["data"]!, "a");
  const engine = await opened(call, trees["engine"]!, "b");
  await call("lock_acquire", { sessionId: data, name: "evidence", note: "B2 measurements" });
  return { call, client, data, engine };
}

describe("lock_acquire with wait", () => {
  test("waits for a lock another session releases meanwhile, and answers the lock", async () => {
    const { call, data, engine } = await held();

    const waiting = call("lock_acquire", { sessionId: engine, name: "evidence", note: "T9", wait: 10 });
    await delay(300);
    await call("lock_release", { sessionId: data, name: "evidence" });
    const answer = await waiting;

    expect(answer.isError).toBe(false);
    expect(answer.structured).toMatchObject({ name: "evidence", agent: "b", note: "T9" });
  });

  test("answers the refusal that names the holder when the time is up, and refuses a wait that is not 0 to 30 whole seconds", async () => {
    const { call, engine } = await held();

    const refused = await call("lock_acquire", { sessionId: engine, name: "evidence", note: "T9", wait: 1 });
    const tooLong = await call("lock_acquire", { sessionId: engine, name: "evidence", note: "T9", wait: 31 });
    const part = await call("lock_acquire", { sessionId: engine, name: "evidence", note: "T9", wait: 1.5 });

    expect(refused).toMatchObject({ isError: true, text: expect.stringMatching(/^'evidence' is held by a \(session .*: B2 measurements$/) });
    expect(tooLong.isError).toBe(true);
    expect(tooLong.text).toContain("wait");
    expect(part.isError).toBe(true);
  });

  test("says in its description to wait in place of asking again", async () => {
    const { client } = await held();

    const tool = (await client.listTools()).tools.find((one) => one.name === "lock_acquire");

    expect(tool?.description).toContain("wait");
    expect(tool?.description).toContain("in place of asking again");
    expect(Object.keys((tool?.inputSchema as { properties: Record<string, unknown> }).properties)).toContain("wait");
  });
});
