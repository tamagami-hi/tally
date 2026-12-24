import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { queueFile } from "../../core/src/land/queue.ts";
import { makeTracked } from "../../core/tests/support/tracked.ts";
import { edit, landingFixture } from "../../core/tests/support/landing.ts";
import { Records } from "../../core/src/store/records.ts";
import { sh } from "../../core/tests/support/repo.ts";
import { rowOf, serving, sessionOn, taskOf } from "./support/calling.ts";

const TASKS = "'4 manifest', '5 transcoder', 'T9 store', 'done'";
const ADD_IT = "give add: true to add it as a new task";

async function commitOnMain(root: string, file: string): Promise<string> {
  await writeFile(join(root, file), "x\n");
  await sh(root, ["add", "--", file]);
  await sh(root, ["commit", "-q", "-m", `feat: ${file}`]);
  return sh(root, ["rev-parse", "--short=7", "HEAD"]);
}

async function tracked() {
  const made = await makeTracked();
  const call = await serving(made.repo);
  return { ...made, call, data: await sessionOn(call, made.trees["data"]!) };
}

describe("task_land on a task the milestone does not have", () => {
  test("a number that begins one task's id is refused and names that task", async () => {
    const { call, root, data } = await tracked();
    const commit = await commitOnMain(root, "fix.rs");

    const refused = await call("task_land", { sessionId: data, milestone: "B2", task: "4", commit });

    expect(refused.isError).toBe(true);
    expect(refused.text).toBe(`'4' is not planned in B2; did you mean '4 manifest'? Its tasks: ${TASKS}; ${ADD_IT}`);
    expect((await rowOf(call, "B2")).tasks.map((one) => one.id)).not.toContain("4");
  });

  test("with add: true it is added as a new task of the session's track and landed", async () => {
    const { call, root, data } = await tracked();
    const commit = await commitOnMain(root, "fix.rs");

    const added = await call("task_land", { sessionId: data, milestone: "B2", task: "6 a follow-up", commit, add: true });

    expect(added.isError).toBe(false);
    expect(await taskOf(call, "B2", "6 a follow-up")).toMatchObject({ track: "data", status: "landed", commit });
  });
});

describe("land_start on a task the milestone does not have", () => {
  test("is refused at the join: no ticket and no commit", async () => {
    const { repo, call, trees, data } = await tracked();
    const tree = trees["data"]!;
    await edit(tree, "src/a.rs");
    const head = await sh(tree, ["rev-parse", "HEAD"]);

    const refused = await call("land_start", { sessionId: data, files: ["src/a.rs"], message: "feat: a\n", milestone: "B2", task: "7 not planned" });

    expect(refused.isError).toBe(true);
    expect(refused.text).toBe(`'7 not planned' is not planned in B2; its tasks: ${TASKS}; ${ADD_IT}`);
    expect((await queueFile(repo).read()).tickets).toEqual([]);
    expect(await sh(tree, ["rev-parse", "HEAD"])).toBe(head);
  });

  test("with add: true it joins, and the ticket keeps add for its recording", async () => {
    const { repo, call, trees, data } = await tracked();
    await edit(trees["data"]!, "src/a.rs");

    const joined = await call("land_start", { sessionId: data, files: ["src/a.rs"], message: "feat: a\n", milestone: "B2", task: "7 not planned", add: true });

    expect(joined.isError).toBe(false);
    expect((await queueFile(repo).read()).tickets[0]?.target).toEqual({ milestone: "B2", task: "7 not planned", add: true });
  });
});

describe("land_run on a task the milestone does not have", () => {
  test("is refused before anything is committed, and with add: true it lands and adds the task", async () => {
    const f = await landingFixture("true");
    await new Records(f.repo).update((ledger) => ({ ledger: { ...ledger, milestones: [{ id: "M2", stage: "A", name: "reader", track: "data", weight: 1, tasks: [{ id: "5 the fix", track: "data", status: "planned", also: [] }] }] }, message: "planned" }));
    await sh(f.root, ["add", "-A"]);
    await sh(f.root, ["commit", "-q", "-m", "records: plan"]);
    const call = await serving(f.repo);
    const session = await sessionOn(call, f.tree);
    await edit(f.tree, "src/new.rs");
    const before = await f.head();

    const refused = await call("land_run", { sessionId: session, files: ["src/new.rs"], messageFile: f.message, milestone: "M2", task: "5" });
    const nowhere = await call("land_run", { sessionId: session, files: ["src/new.rs"], messageFile: f.message, milestone: "M9", task: "x", add: true });
    const head = await f.head();
    const landed = await call("land_run", { sessionId: session, files: ["src/new.rs"], messageFile: f.message, milestone: "M2", task: "6 the follow-up", add: true });

    expect(refused.text).toBe(`'5' is not planned in M2; did you mean '5 the fix'? Its tasks: '5 the fix'; ${ADD_IT}`);
    expect(head).toBe(before);
    expect(nowhere.text).toBe("no milestone 'M9'; known: M2");
    expect(landed.isError, landed.text).toBe(false);
    expect(await taskOf(call, "M2", "6 the follow-up")).toMatchObject({ status: "landed" });
  });
});
