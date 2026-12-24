import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { describe, expect, test } from "vitest";
import { TallyError } from "../../src/errors.ts";
import { findMilestone, findTask } from "../../src/ledger/items.ts";
import { other, plan, wait } from "../../src/ledger/ops.ts";
import { readNotes } from "../../src/records/notes.ts";
import { claimTask, listClaims } from "../../src/state/claims.ts";
import { openSession } from "../../src/state/sessions.ts";
import { owedCommits } from "../../src/ledger/owed.ts";
import { resolveOnMain } from "../../src/git/refs.ts";
import { pickUpCommits } from "../../src/land/pickup.ts";
import { Records, type Repo } from "../../src/store/records.ts";
import { sh } from "../support/repo.ts";
import { makeTracked, type Tracked } from "../support/tracked.ts";

async function named(tracked: Tracked, subject: string, ...trailers: string[]): Promise<string> {
  const body = trailers.length === 0 ? [] : ["-m", trailers.join("\n")];
  await sh(tracked.root, ["commit", "-q", "--allow-empty", "-m", subject, ...body]);
  return sh(tracked.root, ["rev-parse", "--short=7", "HEAD"]);
}

const taskOf = async (repo: Repo, task: string) => findTask(findMilestone(await new Records(repo).readLedger(), "B2"), task);
const missing = async (repo: Repo) => (await owedCommits(repo, await new Records(repo).readLedger())).missing;

async function everyFile(folder: string, root = folder): Promise<Record<string, string>> {
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
  const files: Record<string, string> = {};
  for (const entry of entries) {
    const path = join(folder, entry.name);
    Object.assign(files, entry.isDirectory() ? await everyFile(path, root) : { [relative(root, path)]: await readFile(path, "utf8") });
  }
  return files;
}

describe("the commits on main that name their task, picked up", () => {
  test("three commits naming two tasks are recorded, the task named twice at its newest with the older in also", async () => {
    const tracked = await makeTracked();
    const first = await named(tracked, "feat: manifest", "Task: B2:4 manifest");
    const middle = await named(tracked, "feat: transcoder", "Task: B2:5 transcoder");
    const last = await named(tracked, "fix: manifest again", "Task: B2:4 manifest");

    const picked = await pickUpCommits(tracked.repo);

    expect(picked.recorded).toEqual([`B2 '4 manifest': landed at ${last}`, `B2 '5 transcoder': landed at ${middle}`]);
    expect(await taskOf(tracked.repo, "4 manifest")).toMatchObject({ status: "landed", commit: last, also: [first] });
    expect(await taskOf(tracked.repo, "5 transcoder")).toMatchObject({ status: "landed", commit: middle, also: [] });
    expect(await missing(tracked.repo)).toEqual([]);
  });

  test("a task recorded so tells the tracks that waited on it and gives back its claim, with no session of its own", async () => {
    const tracked = await makeTracked();
    const records = new Records(tracked.repo);
    await records.update((ledger) => wait(ledger, { milestone: "B2", task: "T9 store", what: "the manifest", on: "B2:4 manifest" }));
    const session = await openSession(tracked.repo, { worktree: tracked.trees["data"]!, agent: "claude" });
    await claimTask(tracked.repo, session, await records.readLedger(), "B2", "4 manifest");
    const commit = await named(tracked, "feat: manifest", "Task: B2:4 manifest");

    await pickUpCommits(tracked.repo);

    expect(await listClaims(tracked.repo)).toEqual([]);
    expect((await taskOf(tracked.repo, "T9 store"))?.waitsOn).toBeUndefined();
    expect((await readNotes(tracked.repo)).notes.map((note) => ({ to: note.to, from: note.from, text: note.text }))).toEqual([{ to: ["engine"], from: { track: "main", agent: "tally" }, text: `B2:4 manifest landed at ${commit}; B2 'T9 store' no longer waits on it` }]);
  });

  test("Task: other records the commit with its subject as the note", async () => {
    const tracked = await makeTracked();
    const commit = await named(tracked, "docs: the guide", "Task: other");

    await pickUpCommits(tracked.repo);

    expect((await new Records(tracked.repo).readLedger()).other).toEqual([{ commit, note: "docs: the guide" }]);
  });

  test("a commit that names a task the ledger lacks is left in missing and counted", async () => {
    const tracked = await makeTracked();
    const commit = await named(tracked, "feat: elsewhere", "Task: B2:4");

    const picked = await pickUpCommits(tracked.repo);

    expect(picked).toMatchObject({ recorded: [], left: 1 });
    expect(await missing(tracked.repo)).toEqual([`${commit} feat: elsewhere`]);
  });

  test("a commit recorded by hand is not recorded again, and a records commit with a trailer is passed as before", async () => {
    const tracked = await makeTracked();
    const byHand = await named(tracked, "feat: by hand", "Task: B2:4 manifest");
    await new Records(tracked.repo).update((ledger) => other(ledger, { commit: byHand, note: "by hand" }, resolveOnMain(tracked.root, "main")));
    await named(tracked, "records: something", "Task: B2:5 transcoder");

    const picked = await pickUpCommits(tracked.repo);

    expect(picked.recorded).toEqual([]);
    expect(await taskOf(tracked.repo, "4 manifest")).toMatchObject({ status: "planned" });
    expect(await taskOf(tracked.repo, "5 transcoder")).toMatchObject({ status: "planned" });
  });

  test("a repository whose missing commits name nothing is left byte for byte: no ledger written, no event, no records commit", async () => {
    const tracked = await makeTracked({ commit: true });
    const repo: Repo = { ...tracked.repo, config: { ...tracked.repo.config, context: "records" } };
    await sh(tracked.root, ["add", "-A"]);
    await sh(tracked.root, ["commit", "-q", "-m", "records: the ledger"]);
    await named(tracked, "feat: no trailer");
    await named(tracked, "feat: a body", "just a paragraph");
    const files = await everyFile(repo.recordsDir);
    const head = await sh(tracked.root, ["rev-parse", "HEAD"]);

    const picked = await pickUpCommits(repo);

    expect(picked).toEqual({ recorded: [], commit: null, left: 0, more: false, problems: [] });
    expect(await everyFile(repo.recordsDir)).toEqual(files);
    expect(await sh(tracked.root, ["rev-parse", "HEAD"])).toBe(head);
    expect(await sh(tracked.root, ["status", "--porcelain"])).toBe("");
  });

  test("the records commit names the first three records and how many more, and its body lists every one", async () => {
    const tracked = await makeTracked({ commit: true });
    const ids = ["a1", "a2", "a3", "a4", "a5"];
    await new Records(tracked.repo).update((ledger) => plan(ledger, { milestone: "B2", track: "data", tasks: ids }));
    await sh(tracked.root, ["add", "-A"]);
    await sh(tracked.root, ["commit", "-q", "-m", "records: the ledger"]);
    for (const id of ids) await named(tracked, `feat: ${id}`, `Task: B2:${id}`);

    const picked = await pickUpCommits(tracked.repo);

    const message = await sh(tracked.root, ["log", "-1", "--format=%B"]);
    expect(picked.recorded).toHaveLength(5);
    expect(message).toContain(`${picked.recorded.slice(0, 3).join("; ")}; and 2 more`);
    expect(message).not.toContain(picked.recorded.join("; "));
    expect(message.split("\n").filter((line) => picked.recorded.includes(line))).toHaveLength(5);
  });

  test("at most the number asked are recorded, oldest first, and more says the rest wait", async () => {
    const tracked = await makeTracked();
    const first = await named(tracked, "feat: one", "Task: B2:4 manifest");
    await named(tracked, "feat: two", "Task: B2:5 transcoder");

    const picked = await pickUpCommits(tracked.repo, new Date(), 1);

    expect(picked).toMatchObject({ recorded: [`B2 '4 manifest': landed at ${first}`], more: true });
    expect(await taskOf(tracked.repo, "5 transcoder")).toMatchObject({ status: "planned" });
  });

  test("an operator checkout off main records nothing and says why", async () => {
    const tracked = await makeTracked();
    await named(tracked, "feat: one", "Task: B2:4 manifest");
    const before = await readFile(new Records(tracked.repo).ledgerPath, "utf8");
    await sh(tracked.root, ["checkout", "-q", "-b", "elsewhere"]);

    const refused = await pickUpCommits(tracked.repo).catch((error: unknown) => error);

    expect(refused).toBeInstanceOf(TallyError);
    expect((refused as Error).message).toMatch(/is on elsewhere, not main/);
    expect(await readFile(new Records(tracked.repo).ledgerPath, "utf8")).toBe(before);
  });

  test("the records are one records commit where each write is committed, and none while a landing has its turn", async () => {
    const tracked = await makeTracked({ commit: true });
    await sh(tracked.root, ["add", "-A"]);
    await sh(tracked.root, ["commit", "-q", "-m", "records: the ledger"]);
    const commit = await named(tracked, "feat: one", "Task: B2:4 manifest");

    const picked = await pickUpCommits(tracked.repo);

    expect(picked.commit).not.toBeNull();
    expect(await sh(tracked.root, ["log", "-1", "--format=%s"])).toBe(`records: from Task trailers: B2 '4 manifest': landed at ${commit}`);

    const during = await makeTracked({ commit: true });
    await sh(during.root, ["add", "-A"]);
    await sh(during.root, ["commit", "-q", "-m", "records: the ledger"]);
    await named(during, "feat: one", "Task: B2:4 manifest");
    const head = await sh(during.root, ["rev-parse", "HEAD"]);
    await mkdir(during.repo.stateDir, { recursive: true });
    await writeFile(join(during.repo.stateDir, "queue.json"), JSON.stringify({ tickets: [{ id: "t1", sessionId: "s", track: "data", agent: "a", worktree: during.trees["data"], files: [], state: "turn", since: "2026-12-24T10:00:00.000Z", attempts: 1 }] }));

    const waited = await pickUpCommits(during.repo);

    expect(waited.commit).toBeNull();
    expect(await sh(during.root, ["rev-parse", "HEAD"])).toBe(head);
    expect(await taskOf(during.repo, "4 manifest")).toMatchObject({ status: "landed" });
  });
});
