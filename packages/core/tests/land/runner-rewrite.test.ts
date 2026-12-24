import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { writeRunner } from "../../src/land/runner.ts";
import { FAST } from "../support/line-sh.ts";
import { BUILD, holding, isThere, lined, release, results, startRun, until, withLines } from "../support/running.ts";

const LIMIT_MS = 60_000;

describe("a runner written again while a run of it waits in the line", () => {
  test("leaves the waiting run to end as if nothing happened, with only its own lines on stderr", async () => {
    const env = Object.fromEntries(Array.from({ length: 120 }, (_, index) => [`TALLY_TEST_FILLER_${index}`, "a value long enough that the runner's text runs past what sh reads at its start"]));
    const { repo, tree, other, root } = await lined([BUILD], env);
    const holder = startRun(tree, ["green", "--task", "B2:4 manifest", "--", ...holding(join(root, "held"), join(root, "go"))]);
    await until(() => isThere(join(root, "held")), "the holder to take the place");
    const waiter = startRun(other, ["green", "--task", "B2:T9 store", "--", "true"]);
    await until(() => waiter.err().includes("waiting for the build line"), "the waiter to wait");

    await writeRunner(withLines(repo, [BUILD, { name: "lint-with-a-rather-longer-name", places: 2, kinds: ["clippy", "fmt", "sweep"] }]), other, "engine", { timing: FAST });
    await release(join(root, "go"));
    const [ended] = await Promise.all([waiter.done, holder.done]);

    expect(ended.code).toBe(0);
    expect(ended.err.split("\n").filter((line) => line !== "" && !line.startsWith("tally: "))).toEqual([]);
    expect(await results(other)).toHaveLength(1);
  }, LIMIT_MS);
});
