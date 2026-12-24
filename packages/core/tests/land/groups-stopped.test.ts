import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { BUILD, holding, isThere, lined, startRun, until } from "../support/running.ts";

let left = 0;

const isGone = (group: number): boolean => {
  try {
    process.kill(-group, 0);
    return false;
  } catch (error: unknown) {
    return (error as NodeJS.ErrnoException).code === "ESRCH";
  }
};

describe("the processes a test starts", () => {
  test("may be left running when the test ends, as a failing test leaves them", async () => {
    const { tree, root } = await lined([BUILD]);
    const run = startRun(tree, ["green", "--task", "B2:4 manifest", "--", ...holding(join(root, "held"), join(root, "never"))]);
    await until(() => isThere(join(root, "held")), "the run to hold its place");
    left = run.pid;

    expect(isGone(left)).toBe(false);
  });

  test("are stopped, their whole group, once that test has ended", () => {
    expect([left > 0, isGone(left)]).toEqual([true, true]);
  });
});
