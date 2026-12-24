import { describe, expect, test } from "vitest";
import { findMilestone, findTask } from "../../src/ledger/items.ts";
import { plan } from "../../src/ledger/ops.ts";
import { COMMITS_SESSION, readActivity } from "../../src/records/activity.ts";
import { plansOf, recordPlans } from "../../src/records/from-commits.ts";
import type { NamedCommit } from "../../src/ledger/trailers.ts";
import { Records, type Repo } from "../../src/store/records.ts";
import { sh } from "../support/repo.ts";
import { makeTracked, type Tracked } from "../support/tracked.ts";

const keepingLog = (repo: Repo): Repo => ({ ...repo, config: { ...repo.config, context: "records" } });

async function onMain(tracked: Tracked, subject: string): Promise<string> {
  await sh(tracked.root, ["commit", "-q", "--allow-empty", "-m", subject]);
  return sh(tracked.root, ["rev-parse", "--short=7", "HEAD"]);
}

const named = (commit: string, names: string[], subject = `feat: ${commit}`): NamedCommit => ({ commit, subject, names, at: "2026-12-24T10:00:00+00:00" });

describe("what commits' names plan to record", () => {
  test("a task's commits gather under it, oldest first; other stands alone; known and unnamed commits are passed, left ones counted", async () => {
    const { repo } = await makeTracked();
    const ledger = await new Records(repo).readLedger();
    const commits = [named("aaa0001", ["B2:4 manifest"]), named("aaa0002", []), named("aaa0003", ["other"], "docs: notes"), named("abc1234", ["B2:5 transcoder"]), named("aaa0004", ["B2:5 transcoder", "B2:4 manifest"]), named("aaa0005", ["M9:1"])];

    expect(plansOf(ledger, commits)).toEqual({
      plans: [
        { kind: "task", milestone: "B2", task: "4 manifest", commits: ["aaa0001", "aaa0004"] },
        { kind: "other", commit: "aaa0003", subject: "docs: notes" },
        { kind: "task", milestone: "B2", task: "5 transcoder", commits: ["aaa0004"] },
      ],
      taken: 3,
      left: 1,
      more: false,
    });
  });

  test("at most the number asked are taken, oldest first, and more says some are left for later", async () => {
    const { repo } = await makeTracked();
    const ledger = await new Records(repo).readLedger();
    const commits = [named("aaa0001", ["B2:4 manifest"]), named("aaa0002", ["other"]), named("aaa0003", ["B2:4 manifest"])];

    expect(plansOf(ledger, commits, 2)).toMatchObject({ taken: 2, more: true, plans: [{ kind: "task", commits: ["aaa0001"] }, { kind: "other", commit: "aaa0002" }] });
  });
});

describe("recording what commits name", () => {
  test("each record is one event under the session commits, with what it named and its commits", async () => {
    const tracked = await makeTracked();
    const repo = keepingLog(tracked.repo);
    const first = await onMain(tracked, "feat: first");
    const notes = await onMain(tracked, "docs: notes");
    const second = await onMain(tracked, "feat: second");

    const done = await recordPlans(repo, [{ kind: "task", milestone: "B2", task: "4 manifest", commits: [first, second] }, { kind: "other", commit: notes, subject: "docs: notes" }]);

    expect(done).toEqual({ messages: [`B2 '4 manifest': landed at ${second}`, `${notes}: recorded as 'docs: notes'`], problems: [] });
    const { events } = await readActivity(repo);
    expect(events.map(({ session, track, agent, verb, target }) => ({ session, track, agent, verb, target }))).toEqual([
      { session: COMMITS_SESSION, track: "main", agent: "tally", verb: "task_land", target: `B2 / 4 manifest, ${second} ${first}` },
      { session: COMMITS_SESSION, track: "main", agent: "tally", verb: "task_other", target: `${notes}, other` },
    ]);
    expect(COMMITS_SESSION).toBe("commits");
  });

  test("an event's target is cut at 120 characters, never inside a character of two UTF-16 units", async () => {
    const tracked = await makeTracked();
    const repo = keepingLog(tracked.repo);
    const task = `${"x".repeat(114)}\u{1F600}tail`;
    await new Records(repo).update((ledger) => plan(ledger, { milestone: "B2", track: "data", tasks: [task] }));
    const commit = await onMain(tracked, "feat: long");

    await recordPlans(repo, [{ kind: "task", milestone: "B2", task, commits: [commit] }]);

    const target = (await readActivity(repo)).events.at(-1)?.target ?? "";
    expect(target.length).toBeLessThanOrEqual(120);
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(target)).toBe(false);
  });

  test("a tip-only landing's tasks keep checked tip, and its questions in under", async () => {
    const tracked = await makeTracked();
    const commit = await onMain(tracked, "feat: one");

    await recordPlans(tracked.repo, [{ kind: "task", milestone: "B2", task: "4 manifest", commits: [commit] }], { checked: "tip", under: ["Q-3"] });

    expect(findTask(findMilestone(await new Records(tracked.repo).readLedger(), "B2"), "4 manifest")).toMatchObject({ commit, checked: "tip", under: ["Q-3"] });
  });

  test("a record that fails is a problem, and the others are still recorded", async () => {
    const tracked = await makeTracked();
    const commit = await onMain(tracked, "feat: one");

    const done = await recordPlans(tracked.repo, [{ kind: "task", milestone: "B9", task: "gone", commits: [commit] }, { kind: "other", commit, subject: "feat: one" }]);

    expect(done.messages).toEqual([`${commit}: recorded as 'feat: one'`]);
    expect(done.problems).toEqual([`B9 'gone' at ${commit} was not recorded: no milestone 'B9'; known: B2`]);
  });
});
