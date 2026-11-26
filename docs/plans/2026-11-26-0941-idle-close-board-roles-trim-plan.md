# Tally: the idle close that filled a disk, a board that does not redraw, the role addresses, and the first trim of the tool list

**Written:** 2026-11-26 09:41 IST (2026-11-26 04:11 UTC)
**Base:** `main` at `7ecfbbe`, version 0.9.3 (2,301 tests and one gated check in 323 files, 81 MCP tools, `tools/list` 79,623 characters and 78,313 where no command runs; the builder's list 25,647 and the reviewer's 18,094).
**Status:** the first release is built, on 2026-11-26, as version 0.9.4 with its fix round, 0.9.5, in the 21 commits from `3507ed0` to `e16f86f` (2,349 tests and one gated check in 330 files; the tool list the same byte for byte as 0.9.3). In the service since 2026-11-26, about 11:27 IST. The second release is built, on 2026-11-26, as version 0.10.0 with its fix round, 0.10.1, in the 24 commits from `a6f809b` to `8a1218a` (2,412 tests and one gated check in 350 files; 75 MCP tools and `tools/list` 76,437 characters where commands run, 73 tools and 73,741 characters where none does; the builder's list 27 tools and 26,867, the reviewer's 15 tools and 18,094). It is not in the service when this is written. The text below is the plan as it was written before the builds. Where the first release differs:
- **The version is 0.9.5.** Parts A and B were built as 0.9.4 and reviewed; a fix round followed, and by the operator's counting that round is the next number. 0.9.4 was not released by itself.
- **A read-only folder in a track's notes** was a way to lose notes that this plan did not know, and 0.9.3 had it too: git failed on the folder after deleting the rest of the worktree, and the discard of the kept copy then deleted the same notes there. Now a close makes the worktree's folders writable by their owner before it copies anything, refuses first when a folder cannot be made so or the worktree is locked, keeps a copy whose folders are writable, and never discards the kept copy once the worktree's removal has started.
- **A.3:** a `commands.tmpdir` that names the track's own notes folder itself is not left out, since that would take every note.
- **A.4:** the keep runs before tally removes its landing checkout, so that a refusal changes nothing; the owner's mode bits on the worktree's folders may be added before a refusal by the floor.
- **A.5:** the two notes go to the reader the idle close already tells, the parent track when the config lists it and main otherwise.
- **A cycle's close refused at a track** by the floor says which track stopped it and closes when called again; the keep's refusals are not among `cycle_list`'s blockers.
- **B.1:** the stamps of the records folder's files replace those of `ledger.json` and `phases.json`, which are among them.
- **B.2:** a row already marked not yours offers only Confirm, and an answer that changed nothing leaves a row's buttons as they were.

Where the second release differs:
- **The version is 0.10.1.** Parts C, D and E were built as 0.10.0 and reviewed; a fix round followed, which is the next number. 0.10.0 was not released by itself.
- **C.1:** the role answer for one repository keeps `tools` as the set its address serves, and leaves the three landing tools out of `allowedTools` and of the agent file. The refusal is made by address: it guides a builder registered at a builder's address and is not a wall, since a session at the whole-list address, or the command line, lands as before.
- **D.1:** a wait takes nothing for a session that ended while it waited, and nothing once its client has given up or the service has stopped, on every protocol revision; a stop and a client's abort close an older-revision call's transport to that end. A lock is never held for a session that has closed: the acquire checks the session inside the locks file's lock, a close releases a session's locks after it closes the session, and only locks of open sessions count.
- **D.2:** the kept refusal is the refusal's first 200 characters with each session id replaced by `<session>`. It is the one place where the count keeps words a call gave: it may quote a lock, a task, a track or another session's note.
- **D.3:** a repository's patterns pass over a line longer than 2,000 characters and get 500 ms for one output; when stopped they count nothing, the run is recorded all the same, and its notice says so. The built-in cargo form gained a word boundary, which makes it linear on a long line of digits; the counts it reads are the same.
- **D.4:** the mark that a session committed the records is a file of the service's state. A failure to mark, to commit the log's lines or to flush the waiting records is said by name in the call's answer.
- **Part E:** as written. The seven tools are out of the list and the thirteen stay.

`DESIGN.md` sections 27 and 28 have each of these, with what was measured.
**Builds as:** two releases by one builder, one after the other. **0.9.4** holds Parts A and B and changes no tool. **0.10.0** holds Parts C, D and E and changes the tool list.
**Checked:** every finding below was read against the code at `7ecfbbe` on 2026-11-26, and the count of calls was read from the running service the same morning.
**This repository is public.** This file names no private project, track, lock or path. Keep it that way when you edit it.

## 1. What this answers

Four things reached the planner after 0.9.3 went into the service on 2026-11-21:

1. **Two reports of one bug, 2026-11-23 and 2026-11-26.** The watcher's close of an idle track failed on a named pipe in the track's scratch folder, tried again every two seconds for hours, and left a partial copy each time. The first run left about 15 GB in 4,471 folders. The second filled the disk, which the repositories and the service's own state share, so every listed repository stopped: no landing could take its lock.
2. **A report of 2026-11-23 on the board.** Confirm on "Decisions to confirm" seemed to do nothing until pressed again.
3. **A review of 0.9.3 by the second tracked repository's coordinator, 2026-11-21.** It finds the earlier reviews answered and leaves four items open; two of them keep that repository off the role addresses.
4. **The count of calls,** which 0.9.1 added so that the tool list could be trimmed by use. The operator asked for the trim.

### What the code shows

Each claim of the reports holds at `7ecfbbe`:

- **The copy.** `keepScratch` (`packages/core/src/tracks/keep.ts`) copies with `fs.cp`, recursive, with no filter. Node's `fs.cp` refuses a named pipe (`ERR_FS_CP_FIFO_PIPE`, checked on Node 24.22), and likewise a socket and a device; the same copy with a filter that passes only files, folders and links goes through. The folder is made before the copy and nothing removes it when the copy throws: the only discard, in `removed` (`tracks/close.ts`), covers the `git worktree remove` that comes after.
- **One more way in, which no report names.** `holdsFiles` reads each top-level entry with `stat`, which follows links. A broken symbolic link at the top of the scratch folder throws before anything is copied, and the close fails the same way on every tick.
- **The retry.** `closeIdleTracks` (`tracks/idle.ts`) catches the error into `problems`, and the watcher (`packages/server/src/watcher.ts`) calls it again on its next tick, 2,000 ms later. The uncommitted-files case remembers what it told (`markTold`); a failed close remembers nothing. `freeFolder` gives every try a new stamped name.
- **Nothing is logged.** A watcher's problem is held for the board and never written to the service's output, and a later error replaces an earlier one.
- **The temporary folder.** `commands.tmpdir` may point inside the track's scratch folder, and then the test runs' temporary files are what the close copies.
- **The board.** `fingerprint` (`watcher.ts`) stamps `ledger.json`, `phases.json`, the evidence files and four state files, and for everything else relies on `git status`. Where records wait uncommitted, `decisions.json` already shows as modified, a confirm leaves that line as it was, and no snapshot is pushed. `ToConfirm.tsx` clears `busy` on success and changes nothing else; `busy` is one flag for every row. A second confirm writes a new time over the first.
- **The builder protocol** (`packages/mcp/src/roles.ts`) says "land_start, then land_wait" as step 5 for every repository. **The agent file** names only tally's tools in `tools:`, which the operator's client reads as the whole allow-list.
- **Totals** (`packages/core/src/records/totals.ts`) are read from three runners' summary lines; `judgeRun` files a red with no counted failure as `other`.
- **The log after a records commit.** `records_commit` and `phase_close` are not logged, so that they leave nothing behind; the `session_close` that follows is logged, and in a repository whose records wait, that line waits.

### What the count says

From 2026-11-21 11:03 UTC to 2026-11-26 03:38 UTC: 1,700 calls, all at the whole-list address, 60 tools called, 20 never.

- **It is a short count from mostly one repository.** 1,612 calls came from the first tracked repository, 22 from the second, which was between cycles. A tool that closes a stretch of work (`phase_close`, `cycle_close`) is called once per stretch whatever its worth.
- **Never called (20), 17,775 characters of the list:** `buildlog_render`, `checks_get`, `context_put`, `context_retire`, `covering`, `docs_list`, `docs_read`, `docs_search`, `evidence_manual`, `evidence_run`, `milestone_deliver`, `milestone_remove`, `phase_close`, `project_set`, `question_edit`, `rule_tailor`, `rulebook_adopt`, `rulebook_get`, `trial_end`, `trial_start`.
- **The most called tool is refused 19 times in 20.** `lock_acquire`: 398 calls, 376 refused, 395 of them from track sessions, in 22 hours. The count keeps no reason. The two refusals the tool has are a lock held by another session and a name the config does not list; 22 successes beside 21 releases point to sessions asking again and again for a held lock. Each refusal is an agent's turn spent.
- **Nobody used a role address.** Track sessions called tools the builder's list lacks: `lock_acquire` and `lock_release` (413), `context_pack` (48), `task_land` (34), `buildlog_append` (16), `task_plan` (12), `note_list` (12).

## 2. Read this before building

- `RULES.md`, whole. Rule 8 (schemas change additively), rule 10 (tally removes only what it created) and rule 12 (tests first, no comments, files under 400 lines) decide several choices below.
- `DESIGN.md` section 15 for the watcher and the idle close, section 24 for the role addresses and the work order, section 23 for the count of calls, section 26 for how the service serves and stops.
- The files named in section 1, before the part that changes them.
- **Each behaviour starts with a test seen failing on its assertion.** Where a part names a control, run it and say what it showed.
- **0.9.4 does not change the tool list by a byte.** The fingerprints of `packages/mcp/tests/surface.test.ts` stay. In 0.10.0 they change once, on purpose, in Part E's commit and in the commits of C and D that change a description, and each such commit says why.

## 3. Decisions taken, which the operator may change

| # | Decision | Why |
|---|---|---|
| 1 | Two releases: the fixes first as 0.9.4, the surface change after as 0.10.0. | The disk loop is still armed in the service. A small fix that changes no tool can go live while the trim is still being weighed. |
| 2 | The close keeps copying and does not move the scratch folder. | A copy leaves the worktree whole until `git worktree remove` has succeeded; a move would need a way back when that fails. |
| 3 | A failed idle close is tried again after 5, 10, 20, 40 and 60 minutes, six tries in all, then never by itself. | With nothing left behind, a few slow tries cost nothing and clear a passing fault; an endless one hides a standing fault. |
| 4 | The close refuses when the copy would leave less than 1 GiB free. | The service's state shares the disk with every repository. |
| 5 | `track_close` still refuses a track the config lists, and now says how to retire one. | Rule 10: tally removes only a worktree and a branch it created. |
| 6 | Who lands is a setting of the repository, `roles.builder.lands`, true unless set. | One repository's builders land; another's coordinator lands after a review. |
| 7 | The trim removes the seven tools that were never called **and** have another door, and brings the list's limit from 80,000 back to 77,000. | Section 4, Part E, gives each tool's reason, and names the thirteen never called that stay, with why. |
| 8 | `lock_acquire` may wait, as `land_wait` does. | 376 refused calls in a day. |

## 4. The parts

## Release 0.9.4

### Part A. The idle close

**A.1 A keep that fails leaves nothing.** Whatever throws after `keepScratch` has made its folder, that folder is removed before the error leaves the function, and nothing else is. *Test:* a scratch tree whose copy fails part way; afterwards `.temp/closed/` holds no entry. *Control:* without the change the folder is there.

**A.2 Only what can be copied is kept.**
- Regular files, folders and symbolic links are copied, a link as a link whether or not its target exists. Anything else (a named pipe, a socket, a device) is skipped and counted.
- A top-level entry is judged without following links. A scratch tree that holds nothing but folders and skipped files is not worth a folder, and none is made.
- The close's answer gains `skipped`: how many entries were not copied and the first five, by path inside the worktree. The idle close's note to main says the same in a clause.
- *Tests:* a tree with a named pipe three folders deep closes, the kept folder holds every regular file and no pipe, and `skipped` names it; a broken link at the top level is kept as a link; a tree of pipes alone keeps nothing. *Control:* the first test on the base fails on the pipe and leaves a folder.

**A.3 The configured temporary folder is not kept.** When `commands.tmpdir` is set and the folder it names for this track lies under the worktree's `.temp/`, that folder is left out of the copy, and the answer and the note say so with its path (`leftOut`). A `tmpdir` elsewhere changes nothing. *Test:* with `tmpdir` at `.temp/{track}/tmp`, a file under it is not in the kept folder and a file beside it is.

**A.4 The disk's floor.** Before the folder is made, the close adds up the sizes of what it would copy and reads the free space where `.temp/closed` lives. When the free space less that size is under 1 GiB, it refuses with a sentence that gives both numbers in MB and says what to do: free space, or delete from the worktree's `.temp/` what need not be kept. Nothing is written. When the free space cannot be read, the close goes on. The reader of free space is passed in, so a test can say what it answers. *Test:* with a reader that answers less than the floor, the close refuses, names the numbers and leaves no folder.

**A.5 The idle close remembers a failure.**
- When the close of an idle track throws, the track's rest state (the service's state, not a record) keeps `failed`: when it first failed, when it last failed, how many tries, the first error and the latest.
- The next try by the watcher comes no sooner than 5 minutes after the first failure, then 10, 20, 40 and 60 after each next one. After the sixth failure the watcher does not try again.
- Main is told twice at most: at the first failure, with the error and when tally tries again, and at the sixth, saying that tally will not try again and that `track_close` closes it once the cause is gone.
- The record is cleared by a close that succeeds and by a session ending on the track, which also starts the idle time again.
- While the record stands, the repository's problem on the board names the track, the tries, the first error, the latest where it differs, and the next try or that there is none. It does not fall off after an hour.
- `track_close` called by a session is never held back by the record.
- Only a failure of the close itself is remembered. An error before it, such as a ledger that cannot be read, stays a problem as today and writes nothing.
- *Tests:* the report's two ticks, with the clock passed in: a track that is landed and idle, with a fault in its scratch that A.1 to A.3 do not cure (an unreadable file serves); after the second tick `.temp/closed/` holds nothing, the tries stand at one and main has one note. Then the clock moves six minutes and the tries stand at two. After six failures a tick a day later tries nothing. A session opened and closed on the track clears the record. *Control:* on the base the second tick tries again.

**A.6 A new problem reaches the service's output once.** The service writes one line when a repository's problem text is new, naming the repository, and one when that repository has no problem again. The same text on the next tick writes nothing. A line is at most 500 characters. *Test:* three ticks with one standing problem write one line.

**A.7 The refusal for a listed track says how to retire it.** Its sentence goes on: an operator session takes the track out of the config's tracks with `repo_configure`, moves what it wants kept from the worktree's `.temp/` to the repository's `.temp/closed/`, and removes the worktree and the merged branch with git.

### Part B. The board redraws

**B.1 The fingerprint moves with every record a snapshot shows.** It stamps every file directly in the records folder and every file in its context folder, beside what it stamps today. *Tests:* in a repository whose records wait uncommitted and whose `decisions.json` is already modified: record a decision, take the fingerprint, confirm it through the operator's route, and the fingerprint differs and the next snapshot's `toConfirm` lacks the decision. The same for a question answered through the operator's route, a note posted and a review recorded. *Control:* on the base the first of these fails.

**B.2 The row answers at once.** After a mark that succeeded, the row shows what was done ("Confirmed", or "Marked not yours") with its buttons off, until the next snapshot replaces the list. `busy` belongs to one row; the other rows stay usable.

**B.3 A second mark changes nothing.** Confirming a decision already confirmed answers it as it stands, with `already: true`, writes no file and keeps the first time. The same for a dispute of one already disputed. A confirm after a dispute, and a dispute after a confirm, still change it as today.

## Release 0.10.0

### Part C. The role addresses

**C.1 Who lands.**
- The config takes `roles.builder.lands`, a boolean, true when absent.
- The work order (`brief: "order"`) carries `lands` and, when false, one sentence: the coordinator lands this track after review, so the builder's work ends at its hand-off.
- Step 5 of the builder protocol reads for both cases: unless the work order says `lands: false`, `land_start`, then `land_wait`; with `lands: false`, go to step 6.
- At a builder address, `land_start` in a repository whose builders do not land is refused with that reason. At the whole-list address it works as today, which is how the coordinator lands.
- `GET /api/r/<name>/roles/builder` answers the role for that repository: its own address, the protocol, and an agent file whose allow-list leaves out the three landing tools when its builders do not land. `GET /api/roles/builder` stays as the answer for no repository in particular.

**C.2 The agent file can read and write.** Its `tools:` line holds the client's own tools before tally's: `Read, Write, Edit, Bash, Grep, Glob` for a builder, `Read, Grep, Glob, Bash` for a reviewer, who changes no code. The answer names them in `clientTools`, so a caller with another client knows what to replace. *Test:* the line holds both groups, and a reviewer's holds no tool that writes a file.

**C.3 The builder's list gains `lock_acquire` and `lock_release`.** Its limit stays 30,000.

### Part D. Small items

**D.1 `lock_acquire` may wait.** It takes `wait`, whole seconds from 0 to 30, 0 when absent. With a wait, a call for a lock another session holds is held until the lock is free or the time is up, and then answers as today: the lock, or the refusal that names the holder. An unknown name is refused at once. A stop of the service ends the wait as it ends `land_wait`. The description says to wait in place of asking again.

**D.2 The count keeps the latest refusal.** Each tool's row gains `lastRefused`: when, and the first 200 characters of the refusal. `tally usage --json` and `GET /api/usage` carry it; the Overview table does not. The file stays readable by 0.9.3.

**D.3 A repository's own summary line.** The config takes `commands.totals`, at most eight entries, each with `failed` and optionally `passed` and `ignored`: a pattern of at most 200 characters with exactly one group, which captures a number. The patterns are checked when the config is written. They are applied to each line of a run's output after the three built-in forms, and what they count is added up. A `red` whose output shows a counted failure by such a pattern stays `red`. *Test:* output that prints its passed and failed counts on two lines of their own is filed `red` with the counts; without the config it is filed `other`, as today.

**D.4 A close after a records commit leaves nothing waiting.** A session that committed the records (`records_commit`, `phase_close` or `cycle_close`) and then closes, with nothing waiting but lines of the activity log, has those lines committed by the close, and `recordsCommit` in the close's answer names the commit. A close with any other record waiting behaves as today. *Test:* in a repository whose records wait for the phase, `records_commit` then `session_close` leaves `git status` clean.

### Part E. The trim

**Removed from the list (7).** Each was never called since the count began and has another door.

| Tool | Characters | The other door |
|---|---|---|
| `docs_list`, `docs_read`, `docs_search` | 1,487 | A session has the files in its own worktree. The board's Docs page and its API stay. |
| `buildlog_render` | 557 | `tally buildlog render`, and the board. |
| `checks_get` | 466 | `tally checks get`, and the record's file. |
| `question_edit` | 938 | `tally question edit`. |
| `evidence_run`, where the service runs no command | 1,385 | There it only repeats the runner line `session_open` already gave. It stays listed where commands run. |

- The core functions, the command-line verbs and the board's routes behind them stay. Only the MCP registration, its entry in the tool table and its tests go.
- No sentence that an agent reads still names a removed tool: descriptions, hints, protocols, the briefs and `GUIDE.md`.
- **The limit of the whole list is 77,000** (`MOST_TOOLS_LIST`), where commands run. The builder's stays 30,000 and the reviewer's 22,000. The plan expects about 76,400 where commands run and about 73,600 where none does.

**Never called and kept (13), with why.** The operator may strike any of them.

| Tools | Characters | Why kept |
|---|---|---|
| `context_put`, `context_retire` | 2,379 | The only way to write what `context_pack` (50 calls), the briefs and `covering` read. |
| `phase_close` | 1,010 | It ends a phase and, where records wait for the phase, commits them. The phase open during the count has not ended. |
| `milestone_remove`, `milestone_deliver` | 1,625 | Asked for by the fifth review; repairs to a plan, rare by nature. |
| `evidence_manual`, `trial_start`, `trial_end` | 2,565 | The second repository's review of 2026-11-21 says its next cycle will use them. Judge them after that cycle. |
| `covering` | 1,065 | Named in both role protocols, which nobody has run yet. Judge it once a role address is in use. |
| `rulebook_get`, `rulebook_adopt`, `rule_tailor`, `project_set` | 4,298 | Used when a repository is set up or its rules change. They have no command-line verb, so removing them means writing four. The next candidates. |

## 5. In each release

- **The version:** every `package.json` and the lock file; both protocol revisions, `/api/health`, the build's stamp and `tally version` answer it.
- **`DESIGN.md`:** section 27 for 0.9.4 and section 28 for 0.10.0, in the form of section 26, each with what was measured and what was left out. `README.md` gains a line for each. `GUIDE.md` changes where it describes what a part changes.
- **The checks:** `npm run typecheck`, the whole suite at full parallelism, `npm run smoke`, and a scan of the commits for private words.
- **The image:** `tally:candidate-094`, then `tally:candidate-100`. Never `tally:local`.
- **The private driver** runs on a new scratch folder against each image. For 0.9.4 it gains a close of a track whose scratch holds a named pipe; for 0.10.0, a call to a removed tool, a waited lock, and a builder's refused landing.
- **A report** per release: per part what changed, its commits and tests, each control and what it showed, the counts, and what the builder is least sure of.

## 6. The order of work

1. A.1, A.2, A.3, A.4, each with its test first.
2. A.5, A.6, A.7.
3. Part B.
4. The release work of section 5 for 0.9.4. The planner reviews it here, and the operator is asked about the service.
5. Part C, Part D.
6. Part E last, so that the list changes once.
7. The release work for 0.10.0.

## 7. The planner's checks

- **0.9.4:** the suite and the driver on the planner's own checkout; a real named pipe and a real full-disk refusal through the image, on scratch repositories; two watcher ticks watched in a served scratch repository on a free loopback port; the board in a browser, with a decision confirmed while records wait.
- **0.10.0:** the three lists' sizes and names against this plan; a real client at a builder address of a repository whose builders do not land; an agent file saved and used by a real client's sub-agent; a copy of the first repository's call script, for every call it makes.
- **Both:** the listed repositories' head, branch, status and waiting records before and after a recreate.

## 8. What the operator should know before the service is recreated

- **Until 0.9.4 is in the service, the loop can start again.** A repository switches the idle close off with `worktrees.keep: true` in its config.
- **0.9.4** changes no tool and no record. The service's state gains a field an older build drops when it writes, which loses only the memory of a failed close.
- **0.10.0** removes seven tools from the list. A call to one is answered with the protocol's error for an unknown tool. Rules or scripts of a tracked repository that name one need a look by that repository's own session.
- A client keeps the list it loaded; it sees the new one at its next connection.

## 9. Left out

- **Closing a track the config lists** (rule 10). A.7 words the refusal.
- **A breaker on the number of kept folders.** A.1 and A.5 leave it nothing to count.
- **A prompt to retire old decisions still in force,** which the review calls a trap. Nobody has said what the prompt should look at.
- **A runner on the host that takes a landing's script,** which the review names as still manual by design.
- **A pointer from a removed tool's name to its other door.** The SDK answers an unknown tool itself.
- **The other tools track sessions called outside the builder's list** (`context_pack`, `task_land`, `buildlog_append`, `task_plan`, `note_list`). Whether a builder plans, or records a landing by hand, is the operator's choice of what a builder is.
- **Merging near neighbours** (`milestone_deliver` into `milestone_edit`, `context_retire` into `context_put`). It would save about 1,000 characters and change calls that work.

## 10. What only the operator orders

- Fast-forwarding `main`, recreating the service, pushing, a tag and a release.
- Striking more of the thirteen tools of Part E, or keeping any of the seven.
- Setting `roles.builder.lands` and `commands.totals` in a tracked repository, and registering builders and reviewers at the role addresses: each is that repository's own session's act.
- Rebuilding the main checkout's host build after each release.
