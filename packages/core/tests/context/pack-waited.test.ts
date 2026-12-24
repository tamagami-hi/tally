import { describe, expect, test } from "vitest";
import { contextPack } from "../../src/context/pack.ts";
import { recordEvidence } from "../../src/records/evidence.ts";
import { openSession } from "../../src/state/sessions.ts";
import { Records } from "../../src/store/records.ts";
import { makeTracked } from "../support/tracked.ts";

describe("the task pack's evidence and the build line", () => {
  test("says how long a run waited in the line when it waited, and nothing when it did not", async () => {
    const { repo, trees } = await makeTracked();
    const session = await openSession(repo, { worktree: trees["data"] ?? "", agent: "claude" });
    const run = { milestone: "B2", task: "4 manifest", kind: "green" as const, command: ["cargo", "test"], cwd: trees["data"] ?? "", started: "2026-12-25T09:00:00Z", seconds: 30, exit: 0 };
    await recordEvidence(repo, session, await new Records(repo).readLedger(), { ...run, waited: 125 });
    await recordEvidence(repo, session, await new Records(repo).readLedger(), { ...run, started: "2026-12-25T09:10:00Z", waited: 0 });

    const pack = await contextPack(repo, { level: "task", milestone: "B2", task: "4 manifest" });

    expect(pack.text).toContain("- green exit 0 in 30s, after 125s in the line, at 2026-12-25T09:00:00Z: cargo test");
    expect(pack.text).toContain("- green exit 0 in 30s at 2026-12-25T09:10:00Z: cargo test");
  });
});
