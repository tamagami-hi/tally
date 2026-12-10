# Tally: a track's paths that hold, a review that closes another task's findings, one rule for kept files, and refusals that say more

**Written:** 2026-12-10 22:50 IST (2026-12-10 17:20 UTC)
**Base:** `main` at `e6fb926`, version 0.10.1 (2,412 tests and one gated check in 350 files; 75 MCP tools and `tools/list` 76,437 characters where commands run, 73 tools and 73,741 where none does; the builder's list 27 tools and 26,867, the reviewer's 15 tools and 18,094).
**Status:** built on 2026-12-10 and 2026-12-11 on one branch, as 0.11.0 (Parts A to E) with its fix round 0.11.1, then 0.12.0 (section 11, the second trim) with its fix round 0.12.1, in the 38 commits from `5928fb2` to `5c16a5e` (2,526 tests and one gated check in 370 files; 73 MCP tools and `tools/list` 73,795 characters where commands run, 71 tools and 71,099 where none does; the builder's list 27 tools and 26,877, the reviewer's 15 tools and 18,252; the whole list's limit 75,000). Only 0.12.1 was released. In the service since 2026-12-11, 00:43 IST. The text below is the plan as it was written before the builds. Where the build differs:
- **A file's name is compared as git gives it.** Only a declared path is put in its normal form. The first build trimmed the file's name too, and a file under a folder whose name begins with a space passed as inside the track's paths; the fix round closed it, and reads git's names NUL-separated wherever the guard or the records rely on them.
- **A.3:** at the join and in the direct landing's early check, a committed file counts only when the landing would bring a change to it: a branch that cherry-picked a commit of main, or that carries another track's commits after that track landed, is not refused. The refusal adds the rebase as a way out. The direct landing also checks the range it fast-forwards.
- **An empty list of paths means no paths,** in the guard, in `ledger_check` for one track, in the work order and in what `track_open` stores.
- **B:** the cleared review carries `clearedBy`, and that field is what a task's state reads, so a cycle's close keeps a clearing whichever milestone it archives. Clearing a review takes the right to write its task's track: an operator session, a session of that track or of its parent. A clearing stands when the clearing task is later reviewed `fix`.
- **D.2:** a list of ended sessions that cannot be read is started again and the problem said once.
- **E:** an amend that changes nothing is refused.
- **Added from an earlier check of 0.9.5:** a close that keeps a track's notes says so when the free space could not be read.
- **Section 11** as written.

`DESIGN.md` sections 29 and 30 have each of these, with what was measured.
**Builds as:** 0.11.0 by one builder, Parts A to E in that order; then 0.12.0, section 11.
**Checked:** every finding below was read against the code at `e6fb926` on 2026-12-10, and the count of calls was read from the running service the same evening.
**This repository is public.** This file names no private project, track, lock or path. Keep it that way when you edit it.

## 1. What this answers

Two things reached the planner after 0.10.1 was built on 2026-11-26:

1. **A review of 2026-12-03 by the first tracked repository's coordinator,** after a week of five to ten tracks a day on the service (745 of its own calls, about 31 refused, each sorted by cause). Eight findings and an addendum. It read each against the code of 0.10.1, though the service it used ran 0.9.5.
2. **A report of 2026-12-08** from a builder in the same repository: a landing that named its files was refused on a track whose paths end in a slash, and the same commit landed when no file was named.

### What the code shows

Each claim holds at `e6fb926`:

- **A trailing slash refuses every file.** `isUnder` (`packages/core/src/land/paths.ts`) tests `file === path || file.startsWith(path + "/")`. A path stored as `web/` needs `web//`. `track_open` stores a path as given; `track_edit` already strips the slash from what it adds, which is why a track widened later half works.
- **Three readings of one question.** `matchesPath` (`land/path-checks.ts`) strips `./` and trailing slashes and reads `*`; `isUnder` strips nothing and is also what `ledger_check` uses for one track (`ledger/audit.ts`); `assertWithinParent` (`tracks/open.ts`) strips the asked path and not the parent's.
- **The guard sees only the files a landing names.** `checkTrackPaths` is called with `files` in `joinQueue` (`land/queue.ts`) and `landTrack` (`land/run.ts`). What the branch already holds is never compared with the track's paths, though both places compute it (`branchChanges`) for another check, and the queue's turn (`prepare` in `land/turn.ts`) has the whole range in hand. So a builder who commits on the branch and lands with no files lands any file. The refusal above pushes builders to exactly that.
- **The refusal says "outside them"** for a file that is inside, which sends the agent after the wrong fault.
- **A follow-up review must be of the same task.** `assertFollows` (`records/reviews.ts`) refuses `follows` that names another task's review, and a task's state is its newest review's verdict (`reviewStateOf`). Where a fix lands as a new task, the task that was told `fix` stays open for as long as the records last.
- **Kept files follow three rules.** A run's log: the session's worktree or `.temp/tally/logs` (`records/evidence.ts`), and the refusal names only the worktree. A review's report: the worktree or the repository's `.temp/` (`records/reviews.ts`). A manual check's attachment: the repository's `.temp/` only (`records/manual.ts`).
- **A task is found by its whole id** (`findTask`, `ledger/items.ts`), and twelve places answer `'<id>' is not planned in <milestone>` without naming the tasks that are.
- **An ended session is forgotten.** `getSession` (`state/sessions.ts`) and `ofSession` (`repos/repos.ts`) answer "no session <id>; open one with session_open" whether the id never existed, was closed, or expired as idle a minute ago.
- **The server's instructions and both role protocols say "the folder you work in"** (`packages/mcp/src/source.ts`, `roles.ts`); the parameter is `worktree`. `invalid.ts` has a hint for `cwd` and for no other guess.
- **`decision_record` without an id** refuses a group whose ids are not all `DEC-<n>` by listing up to twenty of them, and does not say which id is free (`records/decision-record.ts`).
- **A rule can be cited already,** as `rule-6`: rules are context entries (`context/entries.ts`). What was refused was `rule 6`, and the refusal's list of what can be cited does not name rules.
- **A build log section cannot grow.** `appendBuildlog` (`records/buildlog.ts`) refuses a second section for a milestone and nothing adds to the first.

### What the count says

From 2026-11-21 11:03 UTC to 2026-12-10: 5,794 calls, 65 tools called.

- **Refused most:** `lock_acquire` 376 of 399 (all before 2026-11-29, and 0.10.0's wait answers it), `context_pack` 69 of 194, `land_start` 41 of 469, `task_claim` 23 of 329, `track_close` 10 of 110.
- **The running version keeps no reason.** `lastRefused` came with 0.10.0, which is not in the service, so the count cannot say why `context_pack` is refused once in three. That is the first thing to read after the next recreate.
- **Three of the seven tools 0.10.0 removed were called since the trim was decided:** `evidence_run` 4 times, `question_edit` twice, `checks_get` once.

## 2. Read this before building

- `RULES.md`, then `DESIGN.md` sections 15 (tracks, their paths and the landing queue), 19 (landings refused early, reviews), 24 (the work order and what a task cites), 23.4 and 28.3 (the count and the kept refusal), and 28 for the form of a release's section.
- **Rule 8, schemas change additively.** This release adds one optional field to a review (`clears`) and one file to the service's state (the sessions that ended). It rewrites no stored track.
- **The whole tool list has 563 characters of room** under its limit of 77,000 where commands run. Nothing here adds a tool; three tools gain a parameter and a few descriptions change by a word. If the list does not fit, tighten words in the descriptions this release touches. Never raise the limit.

## 3. Decisions taken, which the operator may change

1. **The guard covers what a landing brings, not only the files it names.** This is the review's main ask. It refuses work that lands today: a commit on the branch outside the track's paths.
2. **A review clears another task's findings by naming them** (`clears` on a `land` review), not by a field on the fix task. The reviewer who read the fix is the one who says the findings are closed, and one review can clear several.
3. **A short task id is not accepted.** The refusal names the planned tasks and the one that begins as asked. A write to a task is made with its whole id.
4. **No idle limit of its own for an operator session.** The refusal now says that the session expired and when.
5. **A build log section is added to, never replaced.**
6. **A track's paths are folders and files.** A pattern is refused where a track is opened or widened.
7. **The version is 0.11.0.**

## 4. The parts

### Part A. A track's paths

- **A.1 One reading.** One function gives a path's normal form: no surrounding spaces, no leading `./`, no trailing `/`. `isUnder`, `matchesPath`, `assertWithinParent` and the overlap check of `track_edit` compare normal forms on both sides. A stored path with a slash works as it stands: no record is rewritten. A stored path whose normal form is empty (`.`, `./`) names the worktree itself and covers every file.
- **A.2 Stored in normal form.** `track_open` stores normal forms, as `track_edit` does. Both refuse a path with `*` ("a track's paths are folders and files, not patterns; name the folder") and a path whose normal form is empty ("leave paths out for a track that may land any file"). Tracks listed in the config are read with the same function and left as written.
- **A.3 The guard covers what the landing brings.**
  - When a landing joins the queue: `files` and what the branch holds that main does not.
  - At the landing's turn, after the rebase and before any check runs: every file of the range being landed. A file outside the paths ends the ticket as failed with the refusal, and main does not move.
  - In the direct landing (`landTrack`, used by `land_run` and the command line): the same, inside the landing lock.
  - A track with no paths lands any file, as today.
- **A.4 The refusal says where each file is and what to do.** It names the files in `files` and the files already committed on the branch apart, bounded as other lists are, and ends with the way out: `track_edit` with `addPaths` widens a track, which an operator session or a session of its parent track does.
- **A.5** `ledger_check` for one track reads its paths with the same function.

**Tests, each seen failing first:** a stored `web/` and a landing of `web/src/x.ts` is queued; `./web` the same; a child's `web/src` under a parent stored as `web/` opens; `track_open` with `web/` stores `web`; a pattern and `.` are refused at `track_open` and `track_edit`; a commit on the branch outside the paths refuses `land_start` with no files and queues nothing; the same commit made after the landing joined fails the ticket at its turn with main unchanged; `landTrack` refuses the same; `ledger_check` for a track stored with a slash counts its commits. **Controls that must stay green:** `web` does not cover `web2/x.ts`; a track with no paths lands anything; a landing inside its paths lands.

### Part B. A review that closes another task's findings

- **B.1 `review_record` takes `clears`:** up to ten review ids, only with the verdict `land`. Each names a review in the repository's current records that blocks (`fix` or `stop`) and is the newest review of its task.
- **B.2 The state.** A task whose newest review blocks is `clear` when a later `land` review names that review in `clears`. `reviewStateOf` is the one place that decides, so `review_list` with `state`, the tasks a landing still needs reviewed, the landing's note and the board follow. The state carries which review cleared it. A newer blocking review of the same task opens it again.
- **B.3 Refusals that teach.** An id no review has: the answer names the reviews that block now. A review that does not block: nothing to clear. A review that is not its task's newest: the answer names the newest. `clears` with another verdict: only `land` clears. A review of a closed cycle: its task is archived. And `follows` that names another task's review now says to give it in `clears`.
- **B.4 The answer** names what was cleared: the review, its milestone and its task.
- **Stored:** `clears` is a new optional field of a review. 0.10.1 and 0.9.5 keep it when they rewrite the file and show such a task as open, as they do today.

**Tests, each seen failing first:** `fix` on task X, then `land` on task Y with `clears` naming it: X is clear, `review_list` with `state: "open"` no longer lists it and names the clearing review, and X leaves the tasks that need a review where reviews are required; one review clears three; a later `fix` on X opens it again; each refusal of B.3. **Control:** without `clears`, X stays open.

### Part C. One rule for a kept file

A run's log, a review's report and a manual check's attachment are accepted from the same two places: the session's worktree, and the `.temp/` folder of the repository's main checkout. One helper holds the rule, and one sentence refuses, naming both places with their paths. A link that leaves both is refused as today.

**Tests, each seen failing first:** `evidence_record` from a track session with a log under the main checkout's `.temp/ci/`; an attachment inside an operator session's worktree and outside `.temp/`; the three refusals name both places.

### Part D. Small items

- **D.1 A task that is not planned.** One helper answers every lookup of a task by its id. The refusal names the milestone's tasks, bounded, and when exactly one of them begins with what was asked, says so: `'5' is not planned in M2; did you mean '5 the fix'? Its tasks: …`.
- **D.2 An ended session is told why.** The service keeps, per repository and in its own state, the newest 200 sessions that ended: the id, the agent, the track, when, and whether it was closed or expired as idle, with the idle minutes. A call that names one is answered "session <id> (<agent> on <track>) expired at <time> after 241 idle minutes; open a new one with session_open", or "was closed at <time>". An id never seen is answered as today. Both lookups do this: the one inside a repository and the one across the list.
- **D.3 The instructions name the parameter.** The server's two instructions and both role protocols say: give `worktree`, the absolute path of the folder you work in. The hint for a wrong key covers `folder`, `path`, `dir` and `directory` as it covers `cwd`.
- **D.4 The next free decision id.** Where a group's ids are not all `DEC-<n>`, the refusal names the next free id of each form the group uses, counted across every group as `DEC-<n>` is: "…so give the id; the next free are API-4, WEB-9".
- **D.5 Citing a rule.** A test holds that `rule-6` is cited and that the work order quotes it. An unknown id that is a kind and a number in another spelling (`rule 6`, `Rule6`) is answered with the id's form, and the refusal's list of what a task can cite names a rule.

**Tests, each seen failing first,** one per item on its refusal's words; for D.2 also an expired session over each lookup, and the 201st ending dropping the oldest.

### Part E. A build log section can grow

`buildlog_append` takes `amend: true`. It adds to the milestone's section in that group: commits without repeats, `markdown` and `built` as a new paragraph each, and the rows of `verified`, `decided`, `corrected` and `open` after those the section has. With `amend`, `title` and `date` may be left out; one that is given replaces the section's. The stored shape does not change.

- No section to amend: refused, saying to leave `amend` out.
- A section exists and `amend` is not given: the refusal that exists gains "give amend: true to add to it".
- A milestone of a closed cycle is refused as today.

**Tests, each seen failing first:** an amend adds two commits, one of them a repeat, and a `verified` row, and the rendered section shows them; the two refusals.

## 5. In the release

- The version in every `package.json`, the lock file and the tests that name the running version.
- `DESIGN.md` section 29 in the form of section 28: the decisions, what each part changed, what was measured (the three lists' sizes before and after, in both places), the surface, going back, left out. `README.md` gains its line. `GUIDE.md` wherever it describes a track's paths, a review's `follows`, where a kept file may be, the build log and `session_open`.
- **Going back,** said in the design: 0.10.1 and 0.9.5 keep `clears` and do not read it; they read a normal-form path as any other; they ignore the file of ended sessions; an amended section is an ordinary section to them.
- The four fingerprints of `packages/server/tests/surface.test.ts` move in the commits that change the list, and each such commit says which change moved them. The limits stay: 77,000 for the whole list, 30,000 the builder's, 22,000 the reviewer's.
- `npm run typecheck`, the whole suite, `npm run build`, `npm run smoke`, the image, and the end-to-end driver with a step for each part.

## 6. The order of work

1. Part A, the one that matters, whole and committed before anything else.
2. Part B.
3. Part C.
4. Part D, an item at a time.
5. Part E.
6. The release work of section 5.

## 7. The planner's checks

- The suite and the driver, run again by the planner.
- On a scratch service: a track stored with a slash lands a named file; a branch commit outside the paths is refused at the join and at the turn; a review with `clears` empties `review_list` with `state: "open"`; a log under the main checkout's `.temp/`; an expired session's refusal; an amended section.
- The tool list against 0.10.1's: only `review_record`, `buildlog_append` and the descriptions this plan names differ.
- An independent reader on the diff, looking for a way past the guard and for a state a review could be left in.

## 8. What the operator should know before the service is recreated

- **A landing can be refused that passes today.** A track whose branch holds a commit outside its paths is refused at its next landing, at the join or at its turn, with the way out in the refusal. Tracks open at the moment of the recreate are covered too.
- **The service still runs 0.9.5,** so this recreate also brings everything of 0.10.1: the seven tools leave the list (three of them were called since, 7 calls in all), a builder's landing is refused at a builder address where the config says the coordinator lands, and the rest of `DESIGN.md` section 28.
- **Tasks that are open only because their fix landed as another task** stay open until a `land` review names their reviews in `clears`. One review can name up to ten.

## 9. Left out

- **A short task id accepted as the whole one.** The refusal names it instead.
- **An idle limit of its own for an operator session.**
- **Replacing a build log section.**
- **Patterns in a track's paths.**
- **A `fixes` field on a task** that would clear a review when the task lands and is reviewed.
- **Why `context_pack` is refused once in three.** The running version keeps no reason.

## 10. What only the operator orders

The fast-forward of `main`, the recreate of the service, a push, a tag, and the rebuild of the main checkout's host build.

## 11. Release 0.12.0: the second trim (added 2026-12-11)

On 2026-12-11 the operator asked for a trim of the tool list by the count of calls, and left the choice of what goes to the planner. It builds after 0.11.0 and its fix round, as its own small release.

### What the count says

Read from the running service on 2026-12-11: 5,794 calls in the 19 days from 2026-11-21, 62 of the 73 tools that 0.11.0 lists called, 11 never (10,729 characters of the list). Most calls came from one repository; the second was between cycles and two have not started.

### The rule

A tool leaves the list when another door that is in use does the same thing, or when it folds into a tool that stays. A tool that is the only door to something a repository was promised stays, called or not. A wrong removal stops a session's work until the next release; a wrong keep costs one entry in a list that the clients in use load on demand.

### What goes

- **`checks_set` leaves the list.** One call in 19 days, and the largest entry in the list (2,475 characters). The command line's `tally checks set --file F` writes the same record, and it is the door the first tracked repository's scripts use. The core function, the verb and their tests stay; `checks_fingerprint` stays.
- **`milestone_deliver` folds into `milestone_edit`.** Never called. `milestone_edit` already drops deliverables; it gains `delivers`, which adds them, with the same checks and the same answer.
- **The whole list's limit comes down from 77,000 to 75,000 characters.**

### Never called, and kept

| Tools | Why they stay |
|---|---|
| `phase_close` | Phases are in use, and the one open has not ended. It is also what commits the records where they wait for the phase. |
| `rulebook_adopt`, `rule_tailor`, `project_set` | The only way to set a repository up or to change a rule, written on the operator's word and logged. Two listed repositories have not started. |
| `context_put`, `context_retire` | The only way to write what `context_pack`, the briefs and `covering` read; the reviewer's protocol names `context_put`. |
| `covering` | Named in both role protocols. The first tracked repository could not use a role address before 0.10.0, which the service did not run during the count. |
| `trial_start`, `trial_end` | The second tracked repository planned them for its next cycle, which has not run. |
| `milestone_remove` | The one repair for a milestone added by mistake. |

### Called little, and kept

`checks_fingerprint` (4 calls) and `views_claude` (10) each have a command-line verb, and each was called over MCP this month, so a session's habit depends on them. `note_reply` (1), `context_get` (1), `task_unwait` (2), `deferred_list` (2), `cycle_close` (2) and `phase_add` (2) are each the only tool for what they do.

### What the operator should know

- A session that calls `checks_set` or `milestone_deliver` after the recreate gets the protocol's error for an unknown tool. `checks_set` was called once, on 2026-11-23.
- The next candidates, if a harder cut is wanted: the trial pair once the second repository's cycle has run without them, and the three setup tools if they get a command-line verb that is logged as the tools are.
