import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { MOST_TASKS, covering } from "../../src/context/covering.ts";
import { closeCycle } from "../../src/cycles/close.ts";
import { resolveOnMain } from "../../src/git/refs.ts";
import { land, other } from "../../src/ledger/ops.ts";
import { addDecision } from "../../src/records/decisions.ts";
import { Records } from "../../src/store/records.ts";
import { AT, cycling } from "../support/cycling.ts";
import { CLOSE_INPUT } from "../support/pending.ts";
import { sh } from "../support/repo.ts";
import { makeTracked, type Tracked } from "../support/tracked.ts";

async function touch(root: string, file: string, subject: string): Promise<string> {
  await mkdir(join(root, file, ".."), { recursive: true });
  await writeFile(join(root, file), `${subject}\n`);
  await sh(root, ["add", "--", file]);
  await sh(root, ["commit", "-q", "-m", subject]);
  return sh(root, ["rev-parse", "--short=7", "HEAD"]);
}

async function recorded(tracked: Tracked, task: string, commit: string, also: string[] = []): Promise<void> {
  await new Records(tracked.repo).update((ledger) => land(ledger, { milestone: "B2", task, commit, also }, resolveOnMain(tracked.root, "main")));
}

describe("covering's tasks: why a file is as it is", () => {
  test("answers the commits on main that touched the files, newest first, one row a task at its newest commit, other with its note, and none for a commit with no record", async () => {
    const tracked = await makeTracked();
    const first = await touch(tracked.root, "src/a.rs", "feat: a");
    const docs = await touch(tracked.root, "src/a.rs", "docs: a's comment");
    const second = await touch(tracked.root, "src/a.rs", "fix: a again");
    await touch(tracked.root, "src/a.rs", "chore: no record");
    await touch(tracked.root, "src/b.rs", "feat: b");
    await recorded(tracked, "4 manifest", second, [first]);
    await new Records(tracked.repo).update((ledger) => other(ledger, { commit: docs, note: "a comment" }, resolveOnMain(tracked.root, "main")));
    await new Records(tracked.repo).update((ledger) => ({ ledger: { ...ledger, milestones: ledger.milestones.map((one) => ({ ...one, tasks: one.tasks.map((task) => (task.id === "4 manifest" ? { ...task, cites: ["DEC-1"] } : task)) })) }, message: "cited" }));

    const answer = await covering(tracked.repo, { paths: ["src/a.rs"] });

    expect(answer.tasks).toEqual([
      { task: "B2:4 manifest", commit: second, on: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), cites: ["DEC-1"] },
      { other: "a comment", commit: docs, on: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) },
    ]);
    expect(answer.tasksTotal).toBe(2);
  });

  test("a commit recorded on two tasks gives a row to each", async () => {
    const tracked = await makeTracked();
    const commit = await touch(tracked.root, "src/a.rs", "feat: both");
    await recorded(tracked, "4 manifest", commit);
    await recorded(tracked, "5 transcoder", commit);

    const answer = await covering(tracked.repo, { paths: ["src/a.rs"] });

    expect(answer.tasks.map((row) => row.task).sort()).toEqual(["B2:4 manifest", "B2:5 transcoder"]);
    expect(answer.tasksTotal).toBe(2);
  });

  test("a folder asked about covers what lies in it, and a path that begins with a dash is read as a path", async () => {
    const tracked = await makeTracked();
    const commit = await touch(tracked.root, "src/deep/a.rs", "feat: deep");
    await recorded(tracked, "5 transcoder", commit);

    expect((await covering(tracked.repo, { paths: ["src"] })).tasks.map((row) => row.commit)).toEqual([commit]);
    expect((await covering(tracked.repo, { paths: ["--all"] })).tasks).toEqual([]);
  });

  test("keeps fifteen rows at most and counts them all", async () => {
    const tracked = await makeTracked();
    const tasks = Array.from({ length: MOST_TASKS + 2 }, (_, index) => `t${index}`);
    await new Records(tracked.repo).update((ledger) => ({ ledger: { ...ledger, milestones: ledger.milestones.map((one) => ({ ...one, tasks: [...one.tasks, ...tasks.map((id) => ({ id, track: "data", status: "planned" as const, also: [] }))] })) }, message: "planned" }));
    for (const task of tasks) await recorded(tracked, task, await touch(tracked.root, "src/a.rs", `feat: ${task}`));

    const answer = await covering(tracked.repo, { paths: ["src/a.rs"] });

    expect(answer.tasks).toHaveLength(MOST_TASKS);
    expect(answer.tasksTotal).toBe(MOST_TASKS + 2);
    expect(answer.tasks[0]).toMatchObject({ task: `B2:t${MOST_TASKS + 1}` });
    expect(MOST_TASKS).toBe(15);
  });

  test("finds a task a closed cycle archived, and says which cycle", async () => {
    const made = await cycling();
    await closeCycle(made.repo, made.operator, CLOSE_INPUT, AT);

    const answer = await covering(await made.fresh(), { paths: ["a.txt"] });

    expect(answer.tasks).toEqual([{ task: "A1:1 read", commit: made.landed, on: expect.any(String), cycle: 1 }]);
  });
});

describe("a text cut to one line", () => {
  test("is never cut inside a character that takes two UTF-16 units", async () => {
    const tracked = await makeTracked();
    const text = `${"a".repeat(158)}\u{1F600}${"b".repeat(20)}`;
    await addDecision(tracked.repo, { id: "DEC-1", group: "core", text, since: "2026-12-24", status: "in force", state: "in force" }, { operator: true });
    const { changeDecisions } = await import("../../src/records/decisions.ts");
    await changeDecisions(tracked.repo, (file) => ({ file: { ...file, decisions: file.decisions.map((one) => ({ ...one, paths: ["src/**"] })) }, result: undefined }));

    const cut = (await covering(tracked.repo, { paths: ["src/a.rs"] })).decisions[0]?.text ?? "";

    expect(cut.endsWith("…")).toBe(true);
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(cut)).toBe(false);
  });
});

describe("covering by range, and a file whose name git would quote", () => {
  test("names the file as it is, and answers its task", async () => {
    const tracked = await makeTracked();
    const base = await sh(tracked.root, ["rev-parse", "HEAD"]);
    const commit = await touch(tracked.root, "src/é.rs", "feat: é");
    await recorded(tracked, "4 manifest", commit);

    const answer = await covering(tracked.repo, { range: `${base}..HEAD` });

    expect(answer.files).toEqual(["src/é.rs"]);
    expect(answer.tasks).toEqual([{ task: "B2:4 manifest", commit, on: expect.any(String) }]);
  });
});

describe("covering's tracks", () => {
  test("names the open tracks whose branch or worktree changes any of the files, with those files", async () => {
    const tracked = await makeTracked();
    await touch(tracked.trees["data"] ?? "", "src/a.rs", "feat: a on data");
    await mkdir(join(tracked.trees["engine"] ?? "", "src"), { recursive: true });
    await writeFile(join(tracked.trees["engine"] ?? "", "src", "b.rs"), "open\n");

    const answer = await covering(tracked.repo, { paths: ["src/a.rs", "src/b.rs", "src/c.rs"] });

    expect(answer.tracks).toEqual([{ track: "data", files: ["src/a.rs"] }, { track: "engine", files: ["src/b.rs"] }]);
  });
});

describe("covering's records, one line each", () => {
  test("cuts a decision's and an entry's text at 160 characters with a mark, says once how to get them whole, and full gives them whole", async () => {
    const tracked = await makeTracked();
    const long = `${"word ".repeat(40)}end`;
    await addDecision(tracked.repo, { id: "DEC-1", group: "core", text: long, since: "2026-12-24", status: "in force", state: "in force" }, { operator: true });
    const { changeDecisions } = await import("../../src/records/decisions.ts");
    await changeDecisions(tracked.repo, (file) => ({ file: { ...file, decisions: file.decisions.map((one) => ({ ...one, paths: ["src/**"] })) }, result: undefined }));

    const cut = await covering(tracked.repo, { paths: ["src/a.rs"] });
    const whole = await covering(tracked.repo, { paths: ["src/a.rs"], full: true });

    expect(cut.decisions[0]?.text).toHaveLength(160);
    expect(cut.decisions[0]?.text.endsWith("…")).toBe(true);
    expect(cut.whole).toBe("a text cut at 160 characters ends in …; give full: true for the whole");
    expect(whole.decisions[0]?.text).toBe(long);
    expect(whole).not.toHaveProperty("whole");
  });
});
