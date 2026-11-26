import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { openRepo } from "../../core/src/index.ts";
import { cycling } from "../../core/tests/support/cycling.ts";
import { makeTracked } from "../../core/tests/support/tracked.ts";
import { sh } from "../../core/tests/support/repo.ts";
import { connect, opened } from "./support/connect.ts";

const PHASE = { commit: true, batch: true, commitAt: "phase" as const };
const RECORDS = "docs/records";

async function serving() {
  const tracked = await makeTracked(PHASE);
  const configPath = join(tracked.root, RECORDS, "config.json");
  await writeFile(configPath, JSON.stringify({ ...JSON.parse(await readFile(configPath, "utf8")), context: "records" }));
  await sh(tracked.root, ["add", "-A", RECORDS]);
  await sh(tracked.root, ["commit", "-q", "--allow-empty", "-m", "records: settle"]);
  const repo = await openRepo(tracked.root);
  const { call } = await connect(repo);
  const status = (): Promise<string> => sh(tracked.root, ["status", "--porcelain", "--untracked-files=all", "--", RECORDS]);
  return { ...tracked, call, status, operator: await opened(call, tracked.root, "operator") };
}

describe("a session that committed the records, then closes", () => {
  test("with nothing waiting but lines of the activity log, has those lines committed by its close", async () => {
    const { call, operator, status, root } = await serving();
    await call("note_post", { sessionId: operator, to: "all", kind: "heads-up", text: "before the push" });
    const committed = await call("records_commit", { sessionId: operator, why: "before the operator pushes" });

    const closed = await call("session_close", { sessionId: operator });

    expect(committed.structured["commit"]).toEqual(expect.any(String));
    expect(await status()).toBe("");
    expect(closed.structured["recordsCommit"]).toEqual(expect.any(String));
    expect(closed.structured["recordsCommit"]).not.toBe(committed.structured["commit"]);
    expect(closed.structured["records"]).toContain(String(closed.structured["recordsCommit"]));
    expect(JSON.parse(closed.text)).toMatchObject({ recordsCommit: closed.structured["recordsCommit"] });
    const files = (await sh(root, ["show", "--name-only", "--format=", String(closed.structured["recordsCommit"])])).split("\n");
    expect(files.every((file) => file.startsWith(`${RECORDS}/log/`))).toBe(true);
  });

  test("with any other record waiting, behaves as before: nothing is committed", async () => {
    const { call, operator, status } = await serving();
    await call("records_commit", { sessionId: operator, why: "before the operator pushes" });
    await call("note_post", { sessionId: operator, to: "all", kind: "heads-up", text: "after the push" });

    const closed = await call("session_close", { sessionId: operator });

    expect(closed.structured["recordsCommit"]).toBeNull();
    expect(await status()).toContain("notes.json");
  });

  test("a session that committed nothing leaves its close's line waiting, as before", async () => {
    const { call, operator, status } = await serving();

    const closed = await call("session_close", { sessionId: operator });

    expect(closed.structured["recordsCommit"]).toBeNull();
    expect(await status()).toContain(`${RECORDS}/log/`);
  });
});

describe("a session that closed a cycle, then closes", () => {
  test("has the cycle close's line and its own committed, where records wait for the phase", async () => {
    const made = await cycling({ commit: true, batch: true, commitAt: "phase" } as { commit: boolean });
    const configPath = join(made.root, RECORDS, "config.json");
    await writeFile(configPath, JSON.stringify({ ...JSON.parse(await readFile(configPath, "utf8")), context: "records" }));
    await sh(made.root, ["add", "-A", RECORDS]);
    await sh(made.root, ["commit", "-q", "-m", "records: settle"]);
    const { call } = await connect(await openRepo(made.root));

    const closedCycle = await call("cycle_close", { sessionId: made.operator.id, summary: "the reader is built", said: "yes, close cycle one" });
    const waitingBefore = await sh(made.root, ["status", "--porcelain", "--untracked-files=all", "--", RECORDS]);
    await call("session_close", { sessionId: made.operator.id });

    expect(closedCycle.isError).toBe(false);
    expect(waitingBefore).toContain(`${RECORDS}/log/`);
    expect(await sh(made.root, ["status", "--porcelain", "--untracked-files=all", "--", RECORDS])).toBe("");
  });
});
