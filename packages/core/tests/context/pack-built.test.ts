import { describe, expect, test } from "vitest";
import { contextPack } from "../../src/context/pack.ts";
import { sh } from "../support/repo.ts";
import { makeTracked } from "../support/tracked.ts";

describe("the milestone and task packs and a task built and waiting", () => {
  test("carry built on the task, and say it in the task's line", async () => {
    const { repo, trees } = await makeTracked();
    await sh(trees["data"] ?? "", ["commit", "-q", "--allow-empty", "-m", "feat: manifest", "-m", "Task: B2:4 manifest"]);
    const commit = await sh(trees["data"] ?? "", ["rev-parse", "--short=7", "HEAD"]);

    const milestone = await contextPack(repo, { level: "milestone", milestone: "B2" });
    const task = await contextPack(repo, { level: "task", milestone: "B2", task: "4 manifest" });

    const tasks = (milestone.parts["milestone"] as { tasks: { id: string; built?: unknown }[] }).tasks;
    expect(tasks.find((one) => one.id === "4 manifest")?.built).toMatchObject({ commit, track: "data" });
    expect(tasks.find((one) => one.id === "5 transcoder")).not.toHaveProperty("built");
    expect(milestone.text).toContain(`- B2 / 4 manifest: built at ${commit} on data, not landed; evidence records: 0`);
    expect(task.parts["task"]).toMatchObject({ id: "4 manifest", built: { commit, track: "data" } });
    expect(task.text).toContain(`- B2 / 4 manifest: built at ${commit} on data, not landed`);
  });
});
