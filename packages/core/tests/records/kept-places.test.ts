import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { describe, expect, test } from "vitest";
import { recordEvidence } from "../../src/records/evidence.ts";
import { recordManual } from "../../src/records/manual.ts";
import { recordReview } from "../../src/records/reviews.ts";
import { openSession } from "../../src/state/sessions.ts";
import { Records } from "../../src/store/records.ts";
import { AT, cycling } from "../support/cycling.ts";
import { reviewing } from "../support/reviews.ts";

const RUN = { milestone: "B2", task: "4 manifest", kind: "green" as const, command: ["make", "ci"], cwd: ".", started: "2026-12-10T00:00:00Z", seconds: 2, exit: 0 };
const REVIEW = { milestone: "B2", task: "done", reviewer: "a reader", verdict: "land" as const, blocking: 0, summary: "fine" };
const CHECK = { milestone: "A1", task: "1 read", who: "the operator", result: "pass" as const, steps: ["open it"] };

async function written(path: string, text = "ok\n"): Promise<string> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
  return path;
}

const placesOf = (worktree: string, root: string): string => `inside the session's worktree, ${worktree}, or the main checkout's .temp/, ${join(root, ".temp")}`;

describe("a kept file from either of the two places", () => {
  test("evidence_record takes a track session's log under the main checkout's .temp/ci/", async () => {
    const { repo, root, trees } = await reviewing();
    const data = await openSession(repo, { worktree: trees["data"]!, agent: "claude" });
    const log = await written(join(root, ".temp", "ci", "green.log"), "test result: ok. 3 passed; 0 failed\n");

    const { record } = await recordEvidence(repo, data, await new Records(repo).readLedger(), { ...RUN, logPath: log });

    expect(record.log).toMatchObject({ path: log, sha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
  });

  test("evidence_manual takes an attachment inside an operator session's worktree and outside .temp/", async () => {
    const { repo, root, operator } = await cycling();
    const shot = await written(join(root, "shots", "page.png"), "a screenshot\n");

    const { check } = await recordManual(repo, operator, { ...CHECK, attachments: [shot] }, AT);

    expect(check.attachments).toEqual([{ path: shot, sha256: expect.stringMatching(/^[0-9a-f]{64}$/), bytes: 13 }]);
  });
});

describe("a kept file from elsewhere", () => {
  test("is refused by the log, the report and the attachment in one sentence that names both places", async () => {
    const { repo, root, trees, data, head } = await reviewing();
    const elsewhere = "/etc/hostname";

    await expect(recordEvidence(repo, data, await new Records(repo).readLedger(), { ...RUN, logPath: elsewhere })).rejects.toThrow(`the log must be ${placesOf(trees["data"]!, root)}: ${elsewhere}`);
    await expect(recordReview(repo, data, { ...REVIEW, commit: head, report: elsewhere })).rejects.toThrow(`the report must be ${placesOf(trees["data"]!, root)}: ${elsewhere}`);
    const cycle = await cycling();
    await expect(recordManual(cycle.repo, cycle.operator, { ...CHECK, attachments: [elsewhere] }, AT)).rejects.toThrow(`an attachment must be ${placesOf(cycle.root, cycle.root)}: ${elsewhere}`);
  });

  test("a relative path that does not exist names the same two places", async () => {
    const { repo, root, trees, data } = await reviewing();

    await expect(recordEvidence(repo, data, await new Records(repo).readLedger(), { ...RUN, logPath: "green.log" })).rejects.toThrow(`the log does not exist: ${join(trees["data"]!, "green.log")}; a relative path is read against the session's worktree, ${trees["data"]!}; an absolute path under the main checkout's .temp/, ${join(root, ".temp")}, is accepted too`);
  });
});
