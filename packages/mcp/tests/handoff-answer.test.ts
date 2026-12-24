import { describe, expect, test } from "vitest";
import { makeTracked } from "../../core/tests/support/tracked.ts";
import { serving, sessionOn } from "./support/calling.ts";

describe("handoff_write's answer", () => {
  test("says what it wrote and counts the earlier notes, without the history", async () => {
    const { repo, trees } = await makeTracked();
    const call = await serving(repo);
    const data = await sessionOn(call, trees["data"]!);
    await call("handoff_write", { sessionId: data, lines: ["first", "with a second line"] });

    const written = await call("handoff_write", { sessionId: data, task: "4 manifest", lines: ["RED is in", "next: publication", "and a third"] });

    expect(written.isError).toBe(false);
    expect(written.structured).toEqual({ track: "data", task: "4 manifest", at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/), lines: 3, earlier: 1, commit: null, done: true, records: "waiting" });
    expect(written.text).not.toContain("first");
    expect((await call("handoff_read", { track: "data", history: 0 })).structured).toMatchObject({ current: { task: "4 manifest", lines: ["RED is in", "next: publication", "and a third"] }, earlier: 1 });
  });

  test("leaves task out when the note names none", async () => {
    const { repo, trees } = await makeTracked();
    const call = await serving(repo);
    const data = await sessionOn(call, trees["data"]!);

    const written = await call("handoff_write", { sessionId: data, lines: ["a note"] });

    expect(Object.keys(written.structured).sort()).toEqual(["at", "commit", "done", "earlier", "lines", "records", "track"]);
    expect(written.structured).toMatchObject({ track: "data", lines: 1, earlier: 0 });
  });
});
