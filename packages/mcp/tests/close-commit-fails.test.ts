import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { openRepo } from "../../core/src/index.ts";
import { cycling } from "../../core/tests/support/cycling.ts";
import { sh } from "../../core/tests/support/repo.ts";
import { makeTracked } from "../../core/tests/support/tracked.ts";
import { connect, opened } from "./support/connect.ts";

const failing = vi.hoisted(() => ({ commit: false, mark: false }));

vi.mock("@tally/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tally/core")>();
  return {
    ...actual,
    commitLogAfterRecords: (...args: Parameters<typeof actual.commitLogAfterRecords>) => (failing.commit ? Promise.reject(new actual.TallyError("git commit failed in this test")) : actual.commitLogAfterRecords(...args)),
    markRecordsCommitted: (...args: Parameters<typeof actual.markRecordsCommitted>) => (failing.mark ? Promise.reject(new actual.TallyError("the state folder could not be written in this test")) : actual.markRecordsCommitted(...args)),
  };
});

const RECORDS = "docs/records";

afterEach(() => {
  failing.commit = false;
  failing.mark = false;
});

async function withContext(root: string): Promise<void> {
  const path = join(root, RECORDS, "config.json");
  await writeFile(path, JSON.stringify({ ...JSON.parse(await readFile(path, "utf8")), context: "records" }));
  await sh(root, ["add", "-A", RECORDS]);
  await sh(root, ["commit", "-q", "--allow-empty", "-m", "records: settle"]);
}

describe("the close of a session that committed the records", () => {
  test("whose own commit fails says that the log's lines were not committed, and the last session's flush still commits them", async () => {
    const tracked = await makeTracked({ commit: true, batch: true });
    await withContext(tracked.root);
    const { call } = await connect(await openRepo(tracked.root));
    const operator = await opened(call, tracked.root, "operator");
    await call("records_commit", { sessionId: operator, why: "before the push" });
    failing.commit = true;

    const closed = await call("session_close", { sessionId: operator });

    expect(closed.isError).toBe(false);
    expect(closed.text).toContain("the activity log's lines were not committed: git commit failed in this test");
    expect(closed.text).not.toContain("the activity log was not written");
    expect(await sh(tracked.root, ["status", "--porcelain", "--untracked-files=all", "--", RECORDS])).toBe("");
  });
});

describe("a records commit whose mark cannot be written", () => {
  test("says that the mark was not written, not that the log was not", async () => {
    const tracked = await makeTracked({ commit: true, batch: true, commitAt: "phase" });
    await withContext(tracked.root);
    const { call } = await connect(await openRepo(tracked.root));
    const operator = await opened(call, tracked.root, "operator");
    failing.mark = true;

    const committed = await call("records_commit", { sessionId: operator, why: "before the push" });

    expect(committed.isError).toBe(false);
    expect(committed.text).toContain("this session's records commit was not marked, so its close may leave the activity log's lines waiting: the state folder could not be written in this test");
    expect(committed.text).not.toContain("the activity log was not written");
  });

  test("goes on to log a cycle's close", async () => {
    const made = await cycling({ commit: true, batch: true, commitAt: "phase" } as { commit: boolean });
    await withContext(made.root);
    const { call } = await connect(await openRepo(made.root));
    failing.mark = true;

    const closed = await call("cycle_close", { sessionId: made.operator.id, summary: "the reader is built", said: "yes, close cycle one" });
    const events = (await call("activity_get", { sessionId: made.operator.id })).structured["events"] as { verb: string }[];

    expect(closed.isError).toBe(false);
    expect(closed.text).toContain("this session's records commit was not marked");
    expect(events.map((event) => event.verb)).toContain("cycle_close");
  });
});
