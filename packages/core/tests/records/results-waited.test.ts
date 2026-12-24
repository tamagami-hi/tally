import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { RESULTS } from "../../src/land/runner.ts";
import { listEvidence, runRecordSchema } from "../../src/records/evidence.ts";
import { takeResults } from "../../src/records/results.ts";
import { lined, results, startRun } from "../support/running.ts";

describe("a run record's time in the line", () => {
  test("is kept as waited, apart from seconds, from the runner's result", async () => {
    const { repo, tree } = await lined([{ name: "build", places: 1, kinds: ["green"] }]);
    await startRun(tree, ["green", "--task", "B2:4 manifest", "--", "true"]).done;
    const [result] = await results(tree);
    await writeFile(join(tree, RESULTS, result?.["id"] ?? "", "waited"), "42\n");

    await takeResults(repo);

    const [record] = await listEvidence(repo, "B2", "4 manifest");
    expect(record?.waited).toBe(42);
    expect(typeof record?.seconds).toBe("number");
  });

  test("is left out for a result an older runner wrote, which has none", async () => {
    const { repo, tree } = await lined(undefined);
    await startRun(tree, ["green", "--task", "B2:4 manifest", "--", "true"]).done;
    const [result] = await results(tree);
    await rm(join(tree, RESULTS, result?.["id"] ?? "", "waited"));

    await takeResults(repo);

    const [record] = await listEvidence(repo, "B2", "4 manifest");
    expect(record).toBeDefined();
    expect(record !== undefined && "waited" in record).toBe(false);
  });

  test("refuses a waited that is not whole seconds, naming it", async () => {
    const { repo, tree } = await lined(undefined);
    await startRun(tree, ["green", "--task", "B2:4 manifest", "--", "true"]).done;
    const [result] = await results(tree);
    await writeFile(join(tree, RESULTS, result?.["id"] ?? "", "waited"), "soon\n");

    const [taken] = await takeResults(repo);

    expect(taken?.problem).toContain("the result's 'waited' is not whole seconds: 'soon'");
  });

  test("is optional in a stored record, so a record of 0.14.3 reads as before and one with waited keeps it", () => {
    const base = { id: "r1", task: "4 manifest", track: "data", agent: "a", kind: "green", command: ["true"], cwd: "/x", started: "2026-12-25T00:00:00Z", seconds: 1, exit: 0 };

    expect(runRecordSchema.parse(base)).toEqual(base);
    expect(runRecordSchema.parse({ ...base, waited: 5 })).toEqual({ ...base, waited: 5 });
    expect(runRecordSchema.safeParse({ ...base, waited: -1 }).success).toBe(false);
  });
});
