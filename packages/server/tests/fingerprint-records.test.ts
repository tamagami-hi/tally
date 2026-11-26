import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { Hub } from "../src/hub.ts";
import { createServiceApp } from "../src/service.ts";
import { fingerprint, snapshot } from "../src/watcher.ts";
import { recordDecision } from "../../core/src/records/decision-record.ts";
import { noteFrom } from "../../core/src/records/notes.ts";
import { addQuestion } from "../../core/src/records/questions.ts";
import { recordReview } from "../../core/src/records/reviews.ts";
import { addRepo } from "../../core/src/repos/list.ts";
import { Repos } from "../../core/src/repos/repos.ts";
import { openSession, type Session } from "../../core/src/state/sessions.ts";
import type { Repo } from "../../core/src/store/records.ts";
import { sh } from "../../core/tests/support/repo.ts";
import { tmpDir } from "../../core/tests/support/tmp.ts";
import { makeTracked } from "../../core/tests/support/tracked.ts";

const OPERATOR = { "content-type": "application/json", "x-tally-operator": "1" };
const WAITING = ["decisions.json", "questions.json", "reviews.json", "context/notes.json"].map((file) => ` M docs/records/${file}`);
const hubs: Hub[] = [];

afterEach(async () => {
  while (hubs.length > 0) await hubs.pop()?.stop();
});

const review = (repo: Repo, operator: Session, summary: string) => recordReview(repo, operator, { milestone: "B2", task: "4 manifest", commit: "HEAD", reviewer: "a reader", verdict: "land", blocking: 0, summary });
const note = (repo: Repo, text: string) => noteFrom(repo, { track: "main", agent: "operator" }, { to: "all", kind: "heads-up", text });
const question = (repo: Repo, text: string) => addQuestion(repo, { group: "core", question: text, meanwhile: "go on" });

async function waiting() {
  const { repo, root } = await makeTracked();
  const home = await tmpDir("tally-home-");
  await addRepo(home, { root, name: "alpha" });
  const operator = await openSession(repo, { worktree: root, agent: "operator" });
  await recordDecision(repo, operator, { group: "core", text: "JSON only.", said: "JSON only" });
  await question(repo, "Which reader?");
  await review(repo, operator, "first read");
  await note(repo, "first");
  await sh(root, ["add", "-A"]);
  await sh(root, ["commit", "-q", "-m", "records: what waited"]);
  await recordDecision(repo, operator, { group: "core", text: "No dark mode.", said: "not yet" });
  await question(repo, "Which writer?");
  await review(repo, operator, "second read");
  await note(repo, "second");
  const web = await tmpDir("tally-web-");
  await mkdir(web, { recursive: true });
  await writeFile(join(web, "index.html"), "<!doctype html><title>tally</title>");
  const hub = new Hub(new Repos(home));
  hubs.push(hub);
  const app = createServiceApp({ hub, webDir: web, workspace: root });
  const post = (path: string, body: unknown = {}) => Promise.resolve(app.request(path, { method: "POST", headers: OPERATOR, body: JSON.stringify(body) }));
  return { repo, root, operator, post };
}

describe("the fingerprint, where records wait uncommitted and their files already show as modified", () => {
  test("moves when the operator confirms a decision on the board, and the next snapshot no longer offers it", async () => {
    const { repo, root, post } = await waiting();
    const before = await fingerprint(repo);

    const confirmed = await post("/api/r/alpha/operator/decisions/core/DEC-2/confirm");

    expect((await sh(root, ["status", "--porcelain", "--", "docs/records"])).split("\n").map((line) => ` ${line.trim()}`)).toEqual(expect.arrayContaining(WAITING));
    expect(confirmed.status).toBe(200);
    expect(await fingerprint(repo)).not.toBe(before);
    expect((await snapshot(repo)).status.toConfirm.map((row) => row.id)).toEqual(["DEC-1"]);
  });

  test("moves when the operator answers a question on the board, and the next snapshot no longer lists it", async () => {
    const { repo, post } = await waiting();
    const before = await fingerprint(repo);

    const answered = await post("/api/r/alpha/operator/questions/2/answer", { decision: "DEC-1" });

    expect(answered.status).toBe(200);
    expect(await fingerprint(repo)).not.toBe(before);
    expect((await snapshot(repo)).status.questions).toEqual(["1 (core)"]);
  });

  test("moves when a note is posted and when a review is recorded", async () => {
    const { repo, operator } = await waiting();
    const before = await fingerprint(repo);

    await note(repo, "third");
    const noted = await fingerprint(repo);
    await review(repo, operator, "third read");

    expect(noted).not.toBe(before);
    expect(await fingerprint(repo)).not.toBe(noted);
  });
});
