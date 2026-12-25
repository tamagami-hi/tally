# Tally: a landing in one command, commits that name their task, and a build line

**Written:** 2026-12-24 15:56 IST (2026-12-24 10:26 UTC)
**Base:** `main` at `39a3c92`, version 0.12.1 as built on 2026-12-11 (2,526 tests and one gated check in 370 files; 73 MCP tools and `tools/list` 73,795 characters where commands run, 71 tools and 71,099 where none does; the builder's list 27 tools and 26,877, the reviewer's 15 tools and 18,252; the whole list's limit 75,000). The three commits since change the README and one evaluation fixture.
**Status:** section 4 is built, on 2026-12-24 on one branch, as 0.13.0 with its fix rounds 0.13.1 and 0.13.2, in the 45 commits from `bfba8ee` to `7494b91` (2,654 tests and one gated check in 406 files; 73 MCP tools and `tools/list` 74,298 characters where commands run, 71 tools and 71,527 where none does; the builder's list 27 tools and 27,030, the reviewer's 15 tools and 18,282; no tool added or removed, seven changed). Only 0.13.2 was released. In the service since 2026-12-24, 22:00 IST. Section 5 is built, on 2026-12-24 and 2026-12-25 on one branch, as 0.14.0 with its fix rounds 0.14.1, 0.14.2 and 0.14.3, in the 46 commits from `e21200f` to `fee2650` (2,778 tests and one gated check in 430 files; 73 MCP tools and `tools/list` 74,706 characters where commands run, 71 tools and 71,935 where none does; the builder's list 27 tools and 27,313, the reviewer's 15 tools and 18,535; no tool added or removed, four changed: `ledger_check`, `land_start`, `covering`, `track_open`). Of these only 0.14.3 was ever in the service, since 2026-12-25, 00:38 IST. Section 6 is built, on 2026-12-25 on one branch, as 0.15.0 with its fix rounds 0.15.1, 0.15.2, 0.15.3 and 0.15.4, in the 41 commits from `527edc0` to `6f5d0db` (2,872 tests and one gated check in 453 files; 70 MCP tools and `tools/list` 73,170 characters where commands run, 68 tools and 70,399 where none does; the builder's list 25 tools and 26,083, the reviewer's 15 tools and 18,525; three tools removed, `lock_acquire`, `lock_release` and `lock_list`, none added, four changed: `session_close`, `repo_list`, `board_get`, `context_pack`). Of these only 0.15.4 was ever in the service, since 2026-12-25, 10:19 IST. `DESIGN.md` sections 31, 32 and 33 are the builds as they are. The text below is the plan as it was written before the builds. Where the build of section 4 differs:
- **A.2:** a landing that runs no check is not refused for a folder it would link.
- **B.1 and B.2:** the service writes three files for a ticket, not two: its state, its end, and a beat on every tick. A waiting script that sees no beat for five minutes says so and exits 3, so it never waits for ever. A landed ticket's end is written once its recording is there, or thirty seconds after it ended.
- **B.3:** before the turn's script has started, `running` says so: `its script has not started, 2 min`.
- **B.6:** the sentence for a turn that timed out is said only where the queue moves by itself.
- **D.1:** a landing that names a milestone the ledger does not have is refused at the join as well, and `add` does not plant a second spelling of a planned task: an id that differs only by letter case or by spaces at its ends is refused, naming the planned one.
- **G:** the refusal is at every door, `tally decision add` and the board's add included. An import of decisions from documents is not checked.
- **J.1:** the board lists the files at the top of its branches panel, each path whole with its tracks beneath.
- **J.3:** an ended session's record keeps the limit that applied.
- **J.4:** neither case reproduces. Four outputs that never reached a test are each recorded as `other`, and tests now pin them.
- **Section 2's room:** 702 characters are left under the whole list's limit where commands run, not 1,205.

Where the build of section 5 differs:
- **K, a guard the plan did not have:** a track's landing is refused when a commit it brings names, in its trailer, a task its track may not write, whether the landing gives a milestone and task or not: at the join, at the turn and in the direct landing. A task of no track is an operator session's. The pickup of commits already on `main` has no session behind it and is the operator's door.
- **K, the target:** a landing that gives a milestone and task records that task, and its own recording does not read the trailers. A target the session may not write is refused before anything is committed or queued; before, such a landing landed and then failed to record.
- **K.2:** the pickup runs on the first tick, when `main`'s head has changed, and once more when the ledger changes after a run that failed or left a commit; never on a quiet tick. It takes at most 100 commits a run and holds the landing lock only to read what is in flight. A direct landing with a target is in flight, by a mark in the state folder, until it is recorded.
- **K.4:** the check that every commit names a planned task is made at the turn as well as at the join. A landing with no task whose commits name tasks only in part says how many named none.
- **K.5:** `named` lists only the commits that are left, each with why.
- **L:** the web board has no task rows, so a built task is a line under its milestone, with the milestone's count beside its share.
- **M:** the paths reach git as literal names after `--`. `tasksTotal` counts within the newest 300 commits that touch the files. A commit recorded on two tasks answers both.
- **N:** a base whose commits cannot be read holds its track's landing back, saying what could not be read.
- **Section 2's room:** 294 characters are left under the whole list's limit where commands run.

Where the build of section 6 differs:
- **O.1:** at most eight lines, each of 1 to 16 places. `kinds` takes the runner's kind words and `landing`.
- **O.2, how a place is taken:** by one link to its holder's beat, not by a `mkdir`, so a holder killed in the act leaves no place held with no name on it.
- **O.2, when a place is free:** a holder is judged by a beat it writes every five seconds, never by its process: a holder in a container or a sandbox has a process id that is no process to the others. A place is free when its beat is more than 30 seconds old and a waiter has itself read it unchanged in five of its own rounds in a row. The second half does not rest on the clock, so a machine that sleeps, however often, costs no live run its place. A holder paused alone cannot be told from a dead one.
- **O.2, the runner:** it is replaced by a rename, never written in place, and `repo_configure` writes the runner of every open session again when `commands` change, saying in `runners` how many.
- **O.4:** only a run that joined a line records `waited`; a repository with no line gets the records it got before.
- **O.5:** there is no `commands.landing.line`. The landing's checks wait in the line whose `kinds` include `landing`, since a key under `commands.landing` would have switched the direct landing to its clean checkout. The turn takes one place for its whole turn, its wait is not counted in the turn's hour, and `land_cancel` while it waits leaves the line. The direct landing takes a place for each check.
- **O.5, `evidence_run`:** it waits in the same line inside the call, and a call given up while it waits leaves the line and records nothing.
- **O.7:** the held locks leave the answers with the tools: `board_get`, `session_close`, both packs, the snapshot and the board.
- **Section 2's room:** 1,830 characters are left under the whole list's limit where commands run.
**Builds as:** three releases by one builder, each reviewed before the next begins: 0.13.0 (section 4), 0.14.0 (section 5), 0.15.0 (section 6). A fix round after a release's final review takes the next patch number.
**Checked:** every finding below was read against the code at `39a3c92` on 2026-12-24, two were tried in a scratch repository, and the count of calls was read from the running service the same afternoon.
**This repository is public.** This file names no private project, track, lock or path. Keep it that way when you edit it.

## 1. What this answers

A review of 0.12.1, written on 2026-12-24 by the first tracked repository's coordinator, in three papers:

1. **The review:** eight findings, four upgrades and four automations, each finding read by its author in tally's code.
2. **Five sub-agents' answers,** asked that day: three that landed their own work through the queue, two that worked without tally's tools and handed their commits to the coordinator.
3. **Measurements** over every call in its transcripts since 2026-11-04: 7,794 calls, 3,609 of them since the last review, and 186 landing tickets since.

Its verdict, in short: the records are worth having (all 745 commits since the last review have a home, 150 decisions carry the operator's words), and the landing queue has been outgrown. Since 2026-12-11, 87% of that repository's commits reached main without the queue, and where the queue was used, 29 of 48 failed landings failed on the set-up and not on the work.

### What the code shows

Each claim holds at `39a3c92`:

- **A landing fails when the worktree lacks a folder the config links.** `link()` in the turn's script (`packages/core/src/land/land-script.ts`) answers "the worktree has none" and fails the commit. It never looks at the main checkout, and nothing is checked at `land_start`, so a ticket can queue for an hour and fail in seconds. This is 21 of the 48 failures.
- **The landing in one step exists only on the command line.** `tally land` with `TALLY_URL` joins the queue, runs the turn's script and waits (`packages/cli/src/remote.ts`). Over MCP a session polls `land_wait`, capped at 30 seconds (`packages/mcp/src/tools/land.ts`), and must notice its turn within two minutes (`START_MS`, `land/turn.ts`). Nothing in a tool's description or answer names the command line's way. The service's tick already moves the queue every two seconds without a call (`Watcher.tick`, `packages/server/src/watcher.ts`).
- **A second landing replaces the first commit.** `land()` (`ledger/ops.ts`) sets `commit` to the new hash and merges only the `also` the call gives. The earlier commit is in no record until someone repairs it.
- **`task_land` adds a task it does not find.** The same function calls `addTask` for an unknown id. The guide says in one place that a part of an id is refused and in another that an unplanned task is added; both are true of different tools.
- **`context_pack` never reads the session's track.** Its handler (`packages/mcp/src/tools/docs.ts`) passes `track` only when the call gives it, so a track's session that asks for its own pack is refused with "a track pack needs the track".
- **A stage with no milestone left counts as 0.** `summarize` (`status/summary.ts`): `weight === 0 ? 0 : …`. A cycle's close moves finished milestones out of the ledger, so a stage that is wholly done drops to 0%, and the overall figure with it.
- **The standing block lists every milestone,** finished or not (`views/claude.ts`).
- **A decision id is checked inside its group only** (`records/decision-record.ts`), though the next free id is already counted across groups.
- **A landing that names a renamed file fails at `git add`.** `commitNamed` (`land/turn.ts`) runs `git add -- <files>`; after `git mv a b` the path `a` is in neither the worktree nor the index, and git answers "pathspec did not match". Tried in a scratch repository: the add fails, and `git commit -- a b` without it makes the rename's commit.
- **`handoff_write` answers the whole hand-off,** every earlier note included (`records/handoffs.ts`).
- **A task cannot change its track.** `task_plan` refuses to touch another track's task (`plan()`, `ledger/ops.ts`), so a move is a remove and a new plan, which loses what the task carried.
- **Files that two open tracks change** are told to a track's own session (`decorators/sharing.ts`) and answered by `track_list` with `order`. The board's snapshot, which is what the operator watches, does not hold them.
- **`covering` answers decisions and context entries in full and no tasks** (`context/covering.ts`).
- **Git reads a commit's trailers itself:** `git log --format='%(trailers:key=Task,valueonly)'`, tried in the same scratch repository.

**Reported and not reproduced here:** a sub-agent says a run that never reached a test (a wrong argument to the test command, a test runner that failed to start) was recorded as red. `judgeRun` (`records/evidence.ts`) needs a failed test in the run's totals, so the fault, if it is one, is in how a runner's output is counted. Part J has the builder pin it with a test or say it does not reproduce.

### What the count says

From 2026-11-21 11:03 UTC to 2026-12-24, on the running service: 7,400 calls, 67 tools called.

- **`land_wait` is 1,966 of them,** more than one call in four. The review puts 394 million of the 622 million cache-read tokens its sub-agents spent on tally on that one tool, 72% of the answers being the state the caller already had.
- **`context_pack` is refused 70 times of 205,** and the kept refusal now says why: "a track pack needs the track". The last plan could not explain it; Part E fixes it.
- **`lock_acquire` was refused 376 times of 399 and has not been called since 2026-11-28.** The tracked repository serialises its builds with a shell lock of its own, named in 977 commands.
- **`task_land` 306 and `task_other` 224:** records written by hand after the fact.
- **Never called by any repository:** `context_put`, `context_retire`, `milestone_remove`, `project_set`, `rule_tailor`, `rulebook_adopt`, `trial_start`, `trial_end` (7,792 characters of the list).
- **Every call came through the whole list.** The role addresses (`/mcp/builder`, `/mcp/reviewer`) have had no call in 33 days.
- **One repository makes nearly all of them:** the second tracked repository made 21 calls in the period.

## 2. Read this before building

- `RULES.md`, then `DESIGN.md` sections 15 and 19 (tracks, the landing queue, the turn's script), 22.6 (what a run records), 23 (cycles), 24 (the work order), 28 (lock waits, the count) and 29 (the paths guard), and section 30 for the form of a release's section.
- **Rule 8, schemas change additively.** Across the three releases the stored formats gain optional fields only: `on` on a track, `waited` on a run record, `commands.lines`, `commands.landing.line` and `sessions.operatorIdleMinutes` in the config. Nothing stored is rewritten.
- **The whole tool list has 1,205 characters of room** under its limit of 75,000 where commands run. No release here adds a tool. 0.13.0 and 0.14.0 add six parameters and change a few descriptions; 0.15.0 removes three tools. If a list does not fit, tighten words in the descriptions the release touches. Never raise a limit.
- **The service runs in a container and the agents' shells on the host.** What tally writes into a worktree is read by a host shell, at the same absolute path. The turn's script already depends on this; the waiting script (Part B) and the build line (Part O) do too. The build line lives entirely on the host, in the runner.

## 3. Decisions taken, which the operator may change

1. **An unknown task id is refused at every door** unless the call says to add it (Part D). This is the review's ask. It changes `tally task land` and `tally land` for any script that lands a task it never planned: such a script adds `--add`.
2. **A commit that names its task is recorded by the service itself,** with no call (Part K). The other way is one call an operator session makes after main moves. Without a call the ledger is right within seconds, and the review's 396 commits recorded late by hand become none. What a commit names and tally does not record is listed in `ledger_check`, so nothing is silent.
3. **`Task: other` records a commit that belongs to no task,** with its subject as the note.
4. **A stage's share counts the milestones that closed cycles archived** (Part F). The figures of a repository that has closed a cycle rise at the upgrade, to what they were before the close.
5. **The standing block lists unfinished milestones only,** and counts the rest in one line.
6. **A landing links the main checkout's copy of a folder the worktree lacks** (Part A). The log says so. A worktree that changed its dependencies and never installed them is checked against the main checkout's.
7. **The lock tools leave the list in 0.15.0,** when the build line replaces them (Part O). A lock an agent must take and release in separate calls was refused 94% of the time and then abandoned; a place in a line held for exactly one command's life is the shape the repository built for itself.
8. **None of the eight never-called tools leaves.** Each is the only door to something promised: a new repository's set-up (five), a trial (two), removing a milestone (one). If the operator wants a harder cut, the trial pair and the set-up five are next, and the set-up five need a command-line door that agents can reach first.
9. **Two answers change shape:** `handoff_write` answers what it wrote and not the history (Part I); `covering` answers one line a record unless asked for the whole (Part L). `covering` has been called once.
10. **Not built: one landing for several tracks** (the review's first upgrade). With Part K the coordinator's own flow, combine the branches, run the full checks once, fast-forward main, needs no bookkeeping afterwards and shows on the board while it waits. Whether a combined landing inside the queue is still wanted is clearer after a few weeks of that. Section 11 says what it would be.
11. **An operator session gets its own idle limit** (Part J). The last plan left this out; it has now been asked for three times and costs a dozen lines.

## 4. Release 0.13.0: the fixes, and a landing in one command

### Part A. A landing links what the worktree lacks

1. **The turn's script** links the worktree's copy of each `commands.landing.link` path as now. When the worktree has none and the main checkout has, it links the main checkout's and writes one line in the log: `linked web/node_modules from the main checkout: the worktree has none`.
2. **When neither has it, the landing is refused at `land_start`,** before it queues: `the landing links web/node_modules for its checks, and neither the worktree nor the main checkout has one: install it in either, then land again`. The turn says the same if the folder went away meanwhile.
3. **The direct landing** (`land_run`, `tally land` without the service) follows the same rule through the same function.

**Tests, each seen failing first:** a landing from a worktree without the linked folder passes its checks against the main checkout's copy and the log says so; with neither, `land_start` refuses and no ticket is made; a worktree's own copy still wins.

### Part B. A landing in one command

1. **The waiting script.** At `land_start` the service writes one more script beside the turn's scripts in the worktree's landing folder, for this ticket. Run once, it:
   - prints a line whenever the ticket's place changes: its position, who is ahead, and what the one at its turn is running (item 3);
   - at the ticket's turn, runs the turn's script, with its output; a turn prepared again because main moved is run again the same way; a turn's script that says it is already running is left to whoever runs it;
   - when the ticket ends, prints how: `landed at <head>: <n> commit(s)` with the recording and any note, or the problem with the log's path, or `cancelled`; and exits 0, 1 or 2.
2. **How it knows.** The service writes two small files for the ticket in the same folder, each atomically: its state line whenever that changes, and its end. The queue is moved by the service's own tick, so the script makes no network call and needs nothing but `sh`.
3. **What the one ahead is running.** A ticket's `ahead` rows gain `running` for the one at its turn: `commit 2 of 5, check api, 6 min`, read from the turn's commits, the commits its script has finished and the last check its log names. `land_start`, `land_wait`, the board's queue and the waiting script show it.
4. **The answer.** A ticket's `run` is answered at `queued` as well as at `turn`, and is the waiting script. A session runs it once, in the background, when it gets the ticket, and reads the output when it exits. The older way still works unchanged: poll `land_wait`, run `run` at `turn`. So does `tally land`, which runs `run` at the turn.
5. **Only where the queue moves by itself.** The server over stdio has no tick. It answers `run` at `turn` only, the turn's script, as today.
6. **The words.** `land_start`'s description leads with the one command; `land_wait`'s says it is the polling way. The `land` brief, both role protocols and `GUIDE.md` sections 5 and 7 say the same. A turn that was not started answers: `its turn timed out: the script was not started within 2 minutes; run the ticket's run when you join the queue, and it starts at the turn`.

**Tests, each seen failing first:** a ticket behind another is landed by its waiting script alone, with no `land_wait` call, and the script exits 0; a failing check exits 1 and prints the log's path; a cancel exits 2; a turn prepared again is run again; two copies of the script run one set of checks; `ahead` names the running commit and check; the stdio server answers no `run` at `queued`.

### Part C. A second landing keeps the first commit

In `land()`: when the task is already landed at another commit, that commit moves into `also` if it is on main, and the message says `its earlier commit <hash> is kept in also`. If it is not on main, a hash a rebase rewrote or a wrong one, it is dropped and the message says so. `landedAt` stays the first landing's, as now. One function serves every door.

**Tests:** a second `task_land` at another commit keeps both; the same commit twice changes nothing; an earlier hash that is not on main is dropped and named.

### Part D. A task that is not planned is not invented, and a task can move

1. **Unknown ids.** Landing on a task the milestone does not have is refused with the sentence other tools already give (the milestone's tasks, and the one that begins as asked), ending `; give add: true to add it as a new task`. Doors: `task_land`, `land_start` and `land_run` (`add`; the two landings refuse before anything is committed), `tally task land --add`, `tally land --add`.
2. **Moving.** An operator session's `task_plan` with `move: true` moves each named task that exists under another track to the call's track, with everything it carries. Refused for a task that is claimed, naming the holder.

**Tests:** `task_land` with a number that begins one task's id is refused and names it; with `add: true` it adds; a landing through the queue with an unknown task makes no commit and no ticket; a moved task keeps its details, citations and deferred parts; a move by a track's session is refused.

### Part E. `context_pack` reads the session's track

With a session and no `track`, the pack is the session's track's. An operator session on the main branch has none, and its refusal says so: `a track pack needs the track: this session is an operator's, on <main>; give track`.

### Part F. Finished stages count, and the standing block lists open work

1. **A stage's share** is taken over its milestones in the ledger and those that closed cycles archived, each archived one counted as finished at its weight. The overall figure follows. Every reader of the share gets it: the board, `tally status`, Done, the standing block.
2. **The standing block** lists the milestones that are not finished. One line after the table counts the rest: `41 finished milestones are not listed; the board's Done page has them.`

**Tests:** a stage whose milestones were all archived reads 100%; a stage half archived and half open reads the weighted share; a stage that never had a milestone reads 0%; the block of a ledger with finished and open milestones lists the open ones and counts the others.

### Part G. A decision id belongs to the repository

`decision_record` with an id that another group already holds is refused: `<id> is already a decision of <group>; the next free id is <n>`. Replacing inside the id's own group is unchanged. Ids already held twice stay readable, and each is still replaced with its group named.

### Part H. A landing that names a renamed file

`commitNamed` stages each named path that the worktree or the index holds. A named path that neither holds and the branch's head has is a removal already staged, and the commit takes it. A named path that nothing holds is refused by name. The direct landing's worktree mode follows the same rule.

**Test:** after `git mv a b`, a landing that names both lands one commit that renames.

### Part I. `handoff_write` answers what it wrote

`{ track, task?, at, lines: <count>, earlier: <count>, commit }`. The history is `handoff_read`'s.

### Part J. Small things

1. **Files two open tracks change** reach the operator: the board's snapshot and `board_get` gain `overlaps`, at most twenty files with the tracks that change each and the total.
2. **A track opened with no paths** answers a `notice`: it may land any file; `track_edit` gives it paths.
3. **An operator session's idle limit:** `sessions.operatorIdleMinutes` in the config, optional. An operator session expires after it; without it, after `sessions.idleMinutes` as now.
4. **A red that never reached a test.** Write the two cases the sub-agent reports as tests of the totals: a test command refused for a wrong argument, and a runner that failed to start with no test run. Each must be recorded as `other`. If both already are, say so in the progress file and change nothing.

## 5. Release 0.14.0: commits that name their task

### Part K. The trailer, and records made from it

1. **The form.** A commit names a task with a trailer, a line in the last paragraph of its message: `Task: M2:5 the fix`, the milestone, a colon and the task's whole id, as the runner's `--task` takes it. A commit may carry several. `Task: other` says the commit belongs to no task.
2. **Recording.** On its tick, when main has moved, the service looks at the commits on main that `ledger_check` would call missing. Each that names a task the ledger has is recorded as that task's landing, oldest first, through `land()`, so a task that several commits name ends at the newest with the others in `also` (Part C). Each `Task: other` is recorded as `task_other` records it, with the commit's subject as the note. Each record is one event in the activity log under the session `commits`, as the command line's are under `cli`.
3. **What is not recorded.** A trailer that names a milestone or a task the ledger does not have: the pickup never adds a task (Part D). `ledger_check` gains `named`: each such commit, what it names and why it was left.
4. **A landing through the queue** whose commits all name their tasks needs no `milestone` and `task`: the pickup records them after the fast-forward. A landing that checks its tip only is refused unless it has a task or every commit names one.
5. **Where no service runs** nothing is picked up: the commits stay in `missing` with what they name, and `tally task land` records them as now.

**Tests, each seen failing first:** three commits on main naming two tasks are recorded at the tick, the task named twice with its older commit in `also`; `Task: other` is recorded with the subject; a trailer for an unknown task is left and listed in `named`; a commit recorded by hand is not recorded again; a `records:` commit with a trailer is passed as now; a tip-only landing whose commits all name tasks is accepted.

### Part L. Built, waiting

1. **What it is.** A task that is not landed, and that a commit on an open track's branch ahead of main names, is `built`: `{ commit, track, at }`, the newest such commit. It is computed when the board is read and stored nowhere. A commit counts as ahead of main as the paths guard already decides it.
2. **Where it shows.** A task's row in `board_get` and the board (`planned`, with `built`); a milestone's count (`3 of 25 landed, 20 built`) there and in the standing block; `context_pack` at the milestone and task levels. A stage's share does not count it.

**Tests:** a task named by a commit on an open track reads `built` with that track; after the landing it reads landed; a closed track's branch counts for nothing; the milestone's line counts both.

### Part M. `covering` answers why a file is as it is

1. **`tasks`:** the commits on main that touched the files asked about, newest first, each mapped to its home in the ledger, one row a task: `{ task, commit, on, cites }`, fifteen at most with `tasksTotal`. A commit recorded as other gives its note. This reads the ledger's own commits, so it covers history from before trailers.
2. **`tracks`:** the open tracks whose branch or worktree changes any of the files.
3. **One line a record.** A decision's and an entry's text is cut at 160 characters unless the call says `full: true`.
4. **In the work order:** for a track that has paths, the order brief carries the eight newest of `tasks` for them, as `history`.

### Part N. A track opened on another track

`track_open` takes `on`, an open track: the branch starts at that track's head, and the track stores `on`. `track_list` and the board show it. `land_start` on it is refused while its base has commits that main has not: `<track> stands on <base>, which has not landed; land <base> first`. Once the base has landed it lands as any track does. An operator session opens one on any track; a track's session on its own.

## 6. Release 0.15.0: the build line

### Part O. A line for heavy commands

1. **The config.** `commands.lines`: a list of `{ name, places, kinds }`. A run of a kind a line names takes a place in it before it starts. A kind no line names starts at once, which is how a format check gets past a build.
2. **In the runner.** The line is a folder under the main checkout's `.temp/tally/`, shared by every worktree. A run that needs a place writes a waiting ticket and takes a free place when it is the oldest one waiting; taking a place is one `mkdir`, so two runs never hold the same one. A place records who holds it: the track, the kind, the command, since when, the process. A place whose process has ended is free. The runner gives its place back when the command ends, however it ends.
3. **While it waits** the runner prints a line whenever its position or the holder changes: `tally: waiting for the build line, position 2; place 1 is api's green (cargo test), 6 min`.
4. **In the record.** A run record gains `waited`, the seconds spent in the line. `seconds` stays the command's own time.
5. **The landing's checks** take a place in the line that `commands.landing.line` names, when it names one.
6. **Where it shows.** `board_get` and the board gain `lines`: each line's places, who holds each, and how many wait.
7. **The trim.** `lock_acquire`, `lock_release` and `lock_list` leave the list. A `locks` key in a config is still read and no longer used; `repo_list` says so once for a repository that has one. The landing's own lock is another thing and stays.

**Tests, each seen failing first:** with one place, a second run of a listed kind waits until the first ends and records `waited`; a kind not listed runs at once; three waiters are served oldest first; a holder that was killed frees its place; with two places two run together; the three lock tools answer "Tool not found".

## 7. In each release

- The version in every `package.json`, the lock file and the tests that name the running version, started from one of them seen failing.
- A new section of `DESIGN.md` for the release, as built, with what was measured; the README's line; `GUIDE.md` where a tool's use changes.
- `tools/list` measured where commands run and in the image, for the whole list and both role lists, and the fingerprints of the surface test moved on purpose, each change named.
- `npm run typecheck`, the whole suite, `npm run build`, `npm run smoke`, the scan for private names from the base.
- The image as `tally:candidate-<version>`, and the end-to-end driver on it with steps for what the release adds.

## 8. The order of work

1. **0.13.0:** A, C, H, E, G, I (each small and alone), then D, F, J, then B, the largest.
2. **0.14.0:** K, then L (which reads K's trailers), M, N.
3. **0.15.0:** O.

One part to a commit or a small run of commits, tests first, each seen failing.

## 9. The planner's checks

After each release: its own run of the suite; the driver on the image; the image's lists over stdio, compared tool by tool with the release before; the parts tried on a scratch service on a free port, Part B with a real shell waiting in the background and Part O with real processes; and an independent reader, told to attack the waiting script's handling of a turn prepared twice, the pickup's handling of a commit recorded twice, and the line's handling of a dead holder.

## 10. What the operator should know before the service is recreated

- **0.13.0:** a landing on a task that is not planned is refused unless it says `add`; `handoff_write` answers a short acknowledgement; a repository that closed a cycle sees its stage figures rise; its `CLAUDE.md` block shortens at the next write; sessions can land with one background command.
- **0.14.0:** commits on main that name a planned task are recorded without a call, from the first tick. A repository whose ledger is clean sees no change until its commits carry the trailer.
- **0.15.0:** the three lock tools answer "Tool not found". A repository that wants the line names it in `commands.lines`; without it nothing waits.
- **A host build older than the service** drops the new config keys from any config it writes, as before.

## 11. Left out

- **One landing for several tracks.** It would be `land_start` from an operator session with `tracks`, in order: each rebased onto the one before in one clean checkout, the checks run at the tip, main fast-forwarded once, each task recorded from its commits' trailers. Decision 10 says why it waits.
- **A tree hash on a run record.** A run on a clean tree is tied to its commit by `head`; a run on a dirty one is not evidence of any commit, and the record says `dirty`.
- **A brief written from the records.** The order brief already assembles what a task cites, and gains `history` and the built state here. In the reviewing repository a brief is thin because its context was never filled and few of its decisions name files, which no generator mends.
- **A helper for closing a milestone** that reads documents for stale wording: it is that repository's documents and conventions.
- **Recording from commits where no service runs.**
- **The eight never-called tools** (decision 8), and the role addresses, which nothing has called.

## 12. What only the operator orders

Fast-forwarding `main`, rebuilding the main checkout's host build, recreating the service, pushing, and any tag or release.
