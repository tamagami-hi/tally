import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { makeTracked } from "../../core/tests/support/tracked.ts";
import { sh } from "../../core/tests/support/repo.ts";
import { serving, sessionOn, taskOf } from "./support/calling.ts";

async function commitOnMain(root: string, file: string): Promise<string> {
  await writeFile(join(root, file), "x\n");
  await sh(root, ["add", "--", file]);
  await sh(root, ["commit", "-q", "-m", `feat: ${file}`]);
  return sh(root, ["rev-parse", "--short=7", "HEAD"]);
}

describe("task_land on a task already landed", () => {
  test("a second landing at another commit keeps the first in also", async () => {
    const { repo, root, trees } = await makeTracked();
    const call = await serving(repo);
    const data = await sessionOn(call, trees["data"]!);
    const first = await commitOnMain(root, "first.rs");
    const second = await commitOnMain(root, "second.rs");

    await call("task_land", { sessionId: data, milestone: "B2", task: "4 manifest", commit: first });
    const again = await call("task_land", { sessionId: data, milestone: "B2", task: "4 manifest", commit: second });

    expect(again.structured["message"]).toBe(`B2 '4 manifest': landed at ${second}; its earlier commit ${first} is kept in also`);
    expect(await taskOf(call, "B2", "4 manifest")).toMatchObject({ status: "landed", commit: second, also: [first] });
  });
});
