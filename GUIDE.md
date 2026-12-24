# Tally: the guide

How to track a build with tally: one repository, one or more agent sessions in parallel worktrees, one ledger counted from git, a live board, and an MCP server that hands each session exactly the context its level needs. Section 10 covers the service that does this for many repositories at once. [RULES.md](RULES.md) is what the harness enforces; [DESIGN.md](DESIGN.md) is why.

## 1. Start

```bash
npm install && npm run build                      # in the tally checkout
node packages/cli/dist/main.js --help             # or put packages/cli/dist/main.js on PATH as `tally`
```

`tally <command> --help` and `tally <command> <verb> --help` print that command's usage lines, with no repository needed.

In the repository to track, once:

```bash
tally init --config <a config like examples/three-tracks.config.json> --baseline <first commit>
git add docs/records && git commit -m "records: init"
```

`docs/records/config.json` names the project, its main branch, its tracks (each a worktree and a branch), its stages and their weights, the test command and environment of a landing, the paths that make the code fingerprint, the identity records commits carry, and, when it wants them, the build lines (10.31). `docs/records/ledger.json` starts empty. From here every command finds the repository above the current folder or takes `--repo`.

If the repository already kept a `board.json` with scripts, `scripts/cutover_from_board.py` moves it over in one locked step (see its docstring).

## 2. See the build

```bash
tally status                 # terminal tables; --markdown for a chat, --json for a script
tally serve                  # the live board at http://127.0.0.1:47560/
```

Four cards along the top give the head of main, the unpushed commits, today's commits and the open questions. Below them the board shows the open work: each phase that is open, or closed with a milestone unfinished again, and under it only the milestones not yet finished, with their tasks' progress, each naming its configured track and the tracks of its tasks. A milestone is finished when every task of it is on main (or it is marked built) and `ledger_check` lists no gap for it; a line under its phase says how many finished milestones are in Done, a line after the phases how many closed phases are, with the milestones they hold, and an open phase whose milestones are all finished says that an operator session closes it with `phase_close`. The panel counts the open and the finished milestones, and the hero draws a line for each phase on the board and one for the closed rest; the percentages still count everything, and since 0.13.0 that includes the milestones closed cycles archived, each counted as finished at its weight, so a stage whose milestones a cycle's close moved out reads 100% and not 0% (a closed cycle's own view counts its own ledger only). Beside the board are every live worktree with its branch and uncommitted work (each branch in a colour of its own, `main` first in the one accent, the rest ordered by activity: a live session or claim above an idle branch, then the newest commit or tally event, ties by name), the commit graph (`main` on its heavy lane, a branch ahead of `main` forking off it on a lane in the branch's colour, unpushed commits hollow; it opens at the newest 60 and loads the rest as you scroll, a new commit keeping what is loaded and where you are), the ledger's problems, and who is working: each session on its track, each claimed task, and, where the config names a build line, who holds each of its places and how many wait. It updates over server-sent events whenever a ref, a working tree, the ledger or the live state changes. On a 16:9 screen it is three columns; on a 9:16 phone it is one page at a time behind a bottom tab bar. The Done page lists what is finished, in two parts. Phases and tasks: the closed phases first (each with its summary, who closed it and where main stood), then the open phases with something done, each folding out to its finished milestones and to the landed tasks of each milestone, finished or not, with the task's commit, its date (recorded at the landing, or else its commit's) and its deferred parts. Sessions: the ended sessions, read back from the activity log (§16.6 of the design): who, on which track, from when to when, how it ended (closed, expired, or no close recorded), how many writes and which tasks (those it claimed, landed, reviewed or recorded evidence for); the `tally` command's writes are no session and are left out; a repository whose config does not say `context: "records"` keeps no log and lists none. The Evidence page lists each milestone's run records by task, each log opened in place from where it fell. The Docs page, beside Board, Done and Evidence, lists every document by group with its purpose, then the records: a document opens rendered, links between documents stay in the page, and a JSON record opens as a tree. The same process serves the API (`/api/snapshot`, `/api/status`, `/api/graph?limit=<n>` (`{ commits, total }`, laid out from the top; the snapshot carries the first 60 and `graphTotal`), `/api/ledger`, `/api/config`, `/api/done` (`{ counts, phases }`), `/api/done/sessions?limit=<n>` (`{ kept, sessions, total, earlier? }`, the newest 50 unless asked, 500 at most), `/api/evidence`, `/api/evidence/<milestone>`, `/api/evidence/log/<id>`, `/api/docs`, `/api/docs/read?path=<path>`) and the MCP endpoint (`/mcp`).

## 3. Connect an agent

Two transports, one tool set:

- **stdio:** `tally mcp --repo <repository>` runs the MCP server on stdin and stdout; nothing else is written to stdout.
- **HTTP:** `tally serve` exposes the same tools at `http://127.0.0.1:47560/mcp` (streamable HTTP, stateless).

Claude Code, for one repository, from your shell (adds to your user configuration, not to the repository):

```bash
claude mcp add --scope user tally -- node /path/to/tally/packages/cli/dist/main.js --repo /path/to/repository mcp
```

Kiro, in `~/.kiro/settings/mcp.json`:

```json
{ "mcpServers": { "tally": { "command": "node", "args": ["/path/to/tally/packages/cli/dist/main.js", "--repo", "/path/to/repository", "mcp"] } } }
```

Any client that speaks streamable HTTP can use the `/mcp` URL instead. The service also serves each listed repository at `/r/<name>/mcp`: there a read that names no session and no repository reads that repository, and `session_open` refuses a folder of another repository and names that one's address. One server per tracked repository; the live state is shared through files, so a stdio session and the board agree.

## 4. A session's first minute

1. `session_open` with the absolute path of your worktree, your track's name (from `config.json`) and who you are. The path must be that track's worktree and on its branch, or the harness refuses and says which. The repository's own checkout on its main branch opens an operator session, which may write any track.
2. `context_pack` at your level: `project` (the rules, the milestones, who is working), `track` (your tasks, your current hand-off; with your `sessionId` and no `track` it is your session's track, and an operator session on `main`, which has none, is told to give `track`), `milestone`, or `task` (the task, its evidence so far, the hand-off). Read that instead of ten documents; it is assembled from the records at that moment.
3. A plan section the pack points at is a file in your worktree: read it there. The board's Docs page shows the same documents.

## 5. A task's life

A task is named by its whole id, such as `5 the fix`. A part of one is refused, and the refusal names the milestone's tasks, at most twenty, and the one that begins with what you gave when only one does: `'5' is not planned in M2; did you mean '5 the fix'? Its tasks: …` (since 0.11.0). A landing is refused the same way (since 0.13.0), at every door: `task_land`, `land_start` and `land_run` (the two landings before anything is committed or queued), `tally task land` and `tally land`; the sentence ends `; give add: true to add it as a new task`, and `add: true` (`--add` on the command line) adds a task the milestone does not have, under the landing's track; an id that differs from a planned one only by letter case or by spaces at its ends is refused with `add` too, naming the planned one (since 0.13.1) (a milestone of several tracks takes `track` with `task_land`). A landing that names a milestone the ledger does not have is refused the same way, with the milestones it has (since 0.13.1; 0.13.0 let it land and then failed to record it). An operator session moves a task to another track with `task_plan` and `move: true` (`tally task plan --move`), keeping all it carries; a task someone has claimed is refused, naming who.

**A commit names its task** (since 0.14.0). End each commit's message with a last paragraph that is the trailer line `Task: M2:5 the fix`: the milestone, a colon and the task's whole id, as the runner's `--task` takes it; a commit may carry several, and `Task: other` says it belongs to no task. Git reads the key without regard to letter case (`task:` is the same), and the value is matched whole. Where the service runs, its tick records such commits once they are on `main`, with no call: each commit `ledger_check` would call missing that names planned tasks lands them, oldest first, so a task named twice ends at its newest commit with the other in `also`, the tracks that waited are told and the claim is given back; a `Task: other` commit is recorded with its subject as the note. Each record is one event in the activity log under the session `commits` (which Done leaves out, as it leaves out `cli`), and the records go in as one records commit in the repository's records mode. A commit whose names the ledger does not have (a milestone or task not planned, a value that is not `MILESTONE:TASK`, `other` beside a task) is not recorded at all, nothing of it, and `ledger_check` lists it in `named` with why: plan the task, and the next pickup (when `main` next moves) records it, or record it by hand. The tick looks only when `main` has moved, and a pickup that fails is said once among the service's problems and tried again when `main` moves or after five minutes. Where no service runs (over stdio, or the command line alone) nothing on `main` is picked up: the commits stay in `missing`, and `tally task land` records them; a landing with no task through the queue is still recorded from its commits' trailers by its own recording. A landing may name in its trailers only tasks its track may write (since 0.14.1 for a landing with no task, since 0.14.2 for every landing): a commit that names another track's task refuses it at `land_start`, at its turn and in `land_run` and `tally land`, naming the commit, the task and its track; that task is landed by its own track's landing or by an operator session. Since 0.14.2 a target the session may not write (another track's task) is refused by `land_start` and `land_run` before anything lands; `tally land` stays the operator's door. While a commit on an open track's branch names a task that has not landed, the board shows the task as built (10.4).

| step | tool |
| --- | --- |
| take the task, so the board shows it | `task_claim` |
| write the failing test, run it | where the service runs no command, as in its image, the runner line `session_open` gives (10.2); elsewhere `evidence_run` with kind `red` (the command runs in your worktree with the landing environment; the log is kept under `.temp/<track>/tally/`, its hash in the record). A red must show a failed test: one that exits 0, or exits non-zero with no failed test, such as a compile or usage error, is recorded as `other` with a note saying why, and the result's `notice` says so. The failed count is read from cargo's, vitest's and pytest's output, and from the summary lines the config names in `commands.totals` (10.2); for another runner, use `evidence_record` with `summary.failed` |
| make it pass, lint, format | `evidence_run` with `green`, `clippy`, `fmt` (or `evidence_record` for a run you made yourself); a command that ran always answers with what ran, and `recorded: false` with `problem` says the record could not be written, the log being kept all the same. A green must have exited 0: one that did not is recorded as `other`, with the notice "recorded as other, not green: it exited 1", by every path a run is recorded by (`evidence_run`, `evidence_record`, the runner and `tally import evidence`). A run already recorded is not rewritten |
| land it on main | where the service runs: `land_start`, then its `run` once, in the background (since 0.13.0): it waits for the turn, runs the checks and prints how the landing ended, exiting 0 landed, 1 failed (with the log's path) or 2 cancelled (10.3). Elsewhere, `land_run` with the explicit files and the commit message file: rebase, the configured tests, a commit as the operator, a fast-forward; refused when the checkout is dirty, the branch is wrong, files are staged that you did not name, or main moved under you. With `commands.landing` in the config the commit comes first and every commit ahead of main is tested in a clean checkout (section 7); the result's `log` holds their output, and a failure names the commit and that log. With `milestone` and `task` it records that task at the hash it made, the landing's earlier commits in `also`, and releases the claim; a task that is not planned is refused unless the call gives `add: true` (from the shell, `tally land <track> --message F --milestone M --task T [--add] <paths...>`). A landing that succeeds but cannot record says so with the commit, and is still a landing |
| record a landing made without them | where the service runs, a `Task:` trailer in each commit does it (above); else `task_land` or `tally task land` with the commit (and `also` for follow-ups); the claim is released, whoever holds it, since a landed task cannot be worked. Since 0.13.0 a second landing on a task landed at another commit keeps that commit in `also` when it is on main, and drops it, saying so, when it is not (a hash a rebase rewrote); the task keeps its first landing's date |
| leave what the next session cannot find in the commits | `handoff_write` (at most 60 lines), which answers what it wrote since 0.13.0: `{ track, task?, at, lines, earlier, commit }`, the counts of the note's lines and of the earlier notes; `handoff_read` has the notes, and with `history: 0` reads the current note alone, `earlier` counting the notes it left out (10.4) |
| wait on something | `task_wait`, cleared by `task_unwait` (`tally task unwait <milestone> <task>`); a commit that is no task's: `Task: other` in its message, or `task_other` |
| drop a task that will not be done | `task_remove` with `why` (`tally task remove <milestone> <task> --why REASON`): for a task planned by mistake, split into others, or dropped. A landed task stays, since it is the record of its commit. It is refused while another session holds the task or a landing in the queue is to record it. The task's run records stay in the milestone's evidence, the tracks whose tasks wait on it are told, and the message says what the removal leaves behind |
| check | `ledger_check` must say the ledger covers every commit on main |

Every change to a record is written to `docs/records/` at once, so the board and every session see it. By default it also becomes a docs-only `records:` commit on main, made by the harness with the configured identity under the landing lock. With `records.batch: true` in the config, the changes wait on disk and go in as one commit: when the last open session closes, or on `tally records commit`, which must run before a push if a session is still open.

A records commit that cannot take the landing lock fails nothing: the change is on disk, the result shows `commit: null`, and the next records commit carries it. `tally records commit` is the exception, since committing is all it was asked to do: it fails and says so. Any other lock that stays held fails with its name and how long it waited, and says nothing was changed.

## 6. A milestone's close

| step | tool |
| --- | --- |
| index the run records a track kept on its own | `tally import evidence <dir> --milestone M --task T [--kind K] [--flat]`: each `*.json` of the shape `{command, cwd, started, seconds, exit}` becomes a record of that task, its kind read from the file name (red, green, clippy, fmt, land, coverage, sweep) unless `--kind` says, its sibling `.log` hashed and left in place, a `red` with no failed test, or a `green` that did not exit 0, indexed as `other`; a second run indexes nothing twice |
| the code as last verified | `tally checks set --file <record.json>` (the command line only since 0.12.0; `checks_fingerprint` stays a tool), refused unless the record's fingerprint is what `tally checks fingerprint` prints for main (`git log -1 --format=%h <main> -- <the config's code paths>`); `checks get` is the record and `checks render` the Markdown a reader expects |
| the build log's dated section | `tally buildlog append --group G --milestone M --title "T" --date YYYY-MM-DD --file body.md [--commit C]...` (`buildlog_append`), one section per milestone and group. A section grows with `--amend` (`amend: true`, since 0.11.0): it adds commits without repeats, the Markdown and `built` as a new paragraph each, and rows after the section's; `--title` and `--date` may then be left out, and one that is given replaces the section's. `tally buildlog render --group G` is the group's log as Markdown, which the board shows too |
| a decision built | `tally decision setStatus <id> --group G --status "built in M (<commit>)" [--state built] [--by WHO]`; adding or replacing a decision is the operator's alone: `tally decision add\|replace <id> --group G --text "..." --since "..." --status "..." [--why "..."] --operator` |
| the report's manifest | `tally report manifest <date> <name> --group G --narrative <path> [--bundle <dir>] [--fingerprint F] [--evidence M[:T]]... [--decision ID]... [--question N]...`: `docs/records/reports/<date>/<name>.json` cites the records by id and hashes every file of the bundle; the copied logs stay where they are |
| the plans | `tally import plans` rescans `docs/<group>/next` and `docs/<group>/completed` into `plans.json` with each plan's title and status line; `tally plans list` |
| the document map | `tally import documents` rescans every Markdown document (the config's `extraDocs` too) into `documents.json`: its kind, group and title, its purpose from the first README table that links it, and the prose above a decisions or questions file's own rows |
| CLAUDE.md | `tally views claude` writes the standing block between `<!-- tally:standing -->` and `<!-- /tally:standing -->` from the ledger, the tracks and the open questions, and touches nothing else; since 0.13.0 its table lists the milestones that are not finished (a milestone marked built is finished) and one line after it counts the rest (`41 finished milestones are not listed; the board's Done page has them.`); since 0.14.0 a milestone's line counts the tasks built and waiting too (`3 of 25 tasks landed, 20 built`), and a last line gives every session the `Task` trailer; `--check` exits 1 when the block is stale (`views_claude` shows it to any session and writes it for an operator session) |

Bringing an existing repository's Markdown over: `tally import decisions PATH --group G`, `tally import questions PATH --group G`, `tally import checks PATH` and `tally import buildlog PATH --group G`. Each import refuses a file that does not render back byte for byte from its record, so the Markdown can be frozen the day it is imported. Rows answered before the record existed come in with `tally import answered FILE`, a JSON array of `{row, group, question, meanwhile, answeredAt, decision}`; a row the record already holds is refused.

## 7. Parallel tracks

Each track has its worktree and its branch; each session binds to one. A track that only touches part of the repository can name its own `test` command and its `paths` in the config: its landings run that command in place of the repository's, and refuse any file outside those paths, whether the landing names it or the branch already holds it. A path is read without a leading `./` or a closing `/`, so `web/` and `web` are the same folder (since 0.11.0). A track session writes only its track's tasks, evidence and hand-off; it reads everything. A task is held by one session at a time, and a session holds one task at a time. Heavy commands take turns in a build line the config names (`commands.lines`, 10.31): a run of a kind a line names waits for a place before its command starts, and gives it back when the command ends. The named locks and their three tools (`lock_acquire`, `lock_release`, `lock_list`) left in 0.15.0; a call to one is answered "Tool … not found". `board_get` with `scope: "mine"` is your slice of the board: your track's rows, holding only your tasks and notes, with each milestone's whole progress.

When a task of yours waits on another track, `task_wait` names what it waits for and the board draws it; move to a task that does not wait.

**Landing in one command** (since 0.13.0). Where the service moves the queue, `land_start` answers a `run` at once: run it once, in the background, and read what it prints when it exits. It prints a line whenever the ticket's place changes, with who is ahead and what the one at its turn is running (`commit 2 of 5, check api, 6 min`), runs the checks at the turn, and ends with how the landing ended. There is no need to poll `land_wait`; it is the older way, and still works (10.3).

**A landing in a clean checkout.** By default a landing runs its tests in the live worktree before it commits, so they see every draft there, and several commits ahead of main are tested only at the tip. With `commands.landing` in the config, a landing tests exactly what lands:

1. Under the landing lock it makes the usual checks, rebases, and commits the named files on the track's branch.
2. It checks out each commit in `main..<branch>`, oldest first, in the track's landing checkout, and runs the track's test command there. It stops at the first failure and names that commit.
3. On success main fast-forwards to the commit it tested. On any failure main stays, and a commit this landing made is undone with `git reset --soft`: its files stay staged, nothing else in the worktree is touched, and the error gives the log's path.

The worktree is free while the tests run, so the track can keep working. What it commits meanwhile is not on main until its next landing. If it commits during a landing that then fails, the landing's commit stays under the new one and the error says so, since undoing it would take the new commit too. A `--verified-code` landing tests nothing, as without this. The tests hold the landing lock, so a landing of three commits holds it for three runs, and other landings wait for it.

```json
"commands": {
  "test": ["cargo", "test", "--locked"],
  "unset": ["CARGO_TARGET_DIR"],
  "landing": { "link": ["ui/node_modules"], "env": { "CARGO_TARGET_DIR": "{worktree}/target" } }
}
```

`link` lists paths symlinked from the worktree into the checkout after each clean, for instance a dependency folder. A path the commit carries is refused, since the link would hide what lands. Since 0.13.0 a path the worktree does not have is linked from the main checkout, and the landing's log says so (`linked <path> from the main checkout: the worktree has none`); one that neither has refuses the landing before it queues, or before the direct landing commits anything, saying to install it in either; a `--verified-code` landing, which runs no check, is not refused for it (since 0.13.1). The turn says the same if the folder went away meanwhile. `env` values are added to the test environment after `unset`, with `{worktree}` and `{track}` replaced, so a build cache can be shared. Both are optional: `"landing": {}` turns the checkout on with neither. A track's own `test` and `paths` work as before.

The landing checkout is a detached worktree at `<worktree>/.temp/<track>/landing`, made on first use and kept. Each commit is moved in with `git checkout --detach --force` and `git clean -fd`, so ignored files such as build output stay and everything else a run left goes. A folder there that is not that checkout fails the landing rather than being replaced. It has no branch, so the board, the graph and the watcher pass over it. `tally land` and `land_run` both keep the tests' output in `.temp/<track>/tally/landings/`, one log per landing, each commit's run under its hash and subject; `tally land` prints it as well.

## 8. Operating

- Decisions are the operator's: `tally decision add` and `replace` take `--operator`, and no MCP call enters one; `tally question answer <row> <decision>` answers a question row.
- A decision's state is said with `--state`: `in force`, `built`, `partly built`, `decided, not built` or `other`, on `add`, `replace` and `setStatus`. Without it the state is read from the status's first words, and when that gives `other` the answer says so. `--by` names who wrote it, for the activity log; the record's `by` stays the operator's.
- Reading them is cheap: `question_list` returns the open rows and how many were answered, and `answered: true` adds the answered rows; `decision_list` takes a `group` and a list of `ids`.
- Milestones are the operator's: `milestone_add` needs an operator session; `tally milestone add` from the shell is the same.
- `tally status` from a phone over SSH is the terminal view; the board is the same picture live.
- A records commit on main is normal; the check and the status pass over them by prefix, and over any commit that changes only files under the records folder, which `ledger_check` lists in `passed`.
- The old scripts of a repository that was cut over keep working: they hand their command lines to tally.

## 9. Another repository

Copy `examples/three-tracks.config.json`, set the tracks, stages, test command, fingerprint paths and identity, run `tally init --config`, commit `docs/records/`, serve. Nothing in tally knows the first repository's names; everything repository-specific is in that one config.

## 10. One service for many repositories

Sections 1 to 9 describe one server for one repository, started with `--repo`. The service is the same harness for every repository at once: one board, one MCP URL, and nothing to start per repository. It runs in Docker ([README.md](README.md), "Run as a service") or, without Docker, as `tally serve` with no `--repo`. This section is written for the agent that works through it.

**Each repository is separate.** A session belongs to the repository its worktree is in. It reads and writes that repository's records, state and logs, and no tool reaches another's.

### 10.1 Open a session

`session_open({ worktree, agent })`. `worktree` is the absolute path of the folder you work in, and it is enough: tally finds the repository from it and the track from the folder. The answer carries:

- `id`: the session id every writing tool takes.
- `repo` and `track`: where the session is bound.
- `runner`: the path of a script in your worktree (10.2).
- `scratch`: your own folder, `.temp/<track>/` in your worktree, made for you. Plans, notes, logs and throwaway scripts go there, never in `/tmp` and never in another hidden folder (10.10).
- `brief`, in a repository that keeps its context as records (10.8): the project, every rule, your track's unlanded tasks and its hand-off, the context entries that apply to your track's paths, who else is working, how many questions are open, and what the repository's context still lacks. Ask for less with `brief: "work"` or `brief: "land"` (10.14).
- `server`: the service's `version`, how many `tools` it has, and `newest`, the tools of its two latest versions. A client reads the tool list once, when it connects. If a tool named in `newest` is not in your list, your client connected before the service was upgraded: reconnect it. `repo_list` answers the same.

`repo_list` lists the repositories the service tracks. A reading tool called with neither a `sessionId` nor a `repo` goes to the default repository: the first one added, unless the operator picked another. While more than one repository is listed, such an answer names the one it read: `repo` in the structured answer. An answer whose text is its JSON stays one JSON value, which now carries `repo` too; an answer whose text the tool wrote itself, such as `ledger_check`'s, gains a last line saying it read the default and that `repo` names another. With one repository listed, or with a session or a `repo`, the answer is as before.

### 10.2 Run a check

The service has git and no toolchain, so you run every command yourself, in your own shell, through the runner:

```bash
.temp/tally/run green --task "B2:4 manifest" -- cargo test --locked
```

- The first word is the kind of run: `red`, `green`, `clippy`, `fmt`, `sweep`, `coverage`, `land`, `evidence` or `other`, or one of the words `check`, `test`, `lint`, `typecheck`, `build`, `integration` and `e2e`, which are kept as kind `evidence` with the word as their `label` and judged by nothing: the exit is the result. `evidence_list`'s `kind` finds them by the word. Any other word is refused, and the refusal lists both.
- `--task MILESTONE:TASK` ties the run to a task, `--note TEXT` adds a note, and `--scope TEXT` (at most 200 characters) says what ran when it was not the whole, such as "the 31 tests of one module, coverage off". `evidence_record` takes `scope` too.
- The command runs with the repository's configured environment, in the folder you called the script from. Its output is shown live and kept in a log under the repository's `.temp/tally/logs/<track>/`.
- The script exits with the command's exit code.
- A kind a build line names (`commands.lines`, 10.31) waits for a place in that line before the command starts, printing `tally: waiting for the build line, position 2; place 1 is api's green (cargo test), 6 min` when its position or a holder changes, and gives the place back when the command ends, whatever way; the record's `waited` is the whole seconds it waited, apart from `seconds`, the command's own. A kind no line names starts at once.

Within two seconds the service takes the result in as a run record with the log's hash, and your next tool answer says so under `inbox`.

**A repository's own summary lines.** A red is filed `red` only when its output shows a failed test, which tally reads from cargo's, vitest's and pytest's summary lines. A test runner of the repository's own, such as a shell script that prints `passed 7` and `failed 2` on lines of their own, is named in the config's `commands.totals` (at most eight entries): each entry has `failed` and may have `passed` and `ignored`, a regular expression of at most 200 characters with exactly one group, which captures the number, such as `{"failed": "^failed (\\d+)$", "passed": "^passed (\\d+)$"}`. `repo_configure` refuses a pattern that does not compile or has another number of groups. The patterns are applied to each line of the output after the three built-in forms, and what they count is added up. Two limits keep one repository's pattern from holding the service: a line longer than 2,000 characters is passed over by them (a summary line is short), and they get 500 ms for one output, all lines and patterns together. When the time runs out they count nothing: the summary is what the built-in forms read, the run is recorded all the same, and its `notice` and stored `note` say "the config's commands.totals patterns were stopped after 500 ms on this output and counted nothing". A `red` that then shows no failed test is filed `other`, and its notice holds both sentences.

**What a run record says it ran on.** A run made through the runner, or by `evidence_run` on the host, records:
- `cwd`: the folder the command ran in. From the runner that is the folder you called it from, which may be below the worktree's root, so a record can be replayed as it was run.
- `head`: the commit the worktree was at when the run began.
- `dirty`: whether the worktree held uncommitted changes then (a changed tracked file, or a file git neither tracks nor ignores). What tally keeps in the worktree (`.temp/tally/`, and `.temp/<track>/tally/` and `.temp/<track>/landing/`) does not count. It is read with `git status --no-optional-locks`, which writes nothing into the repository.

A run recorded with `evidence_record` has neither `head` nor `dirty`, and a record made before 0.6.0 has neither. `evidence_list` answers them with the record, and the Evidence page shows the head, shortened, and "with uncommitted changes" when there were. Commit first and run after, and a reader can tell what was tested.

**A result it can't accept** is set aside under `results/refused/`, and tally leaves your track a note saying which run, why, and where the result is kept. A result that names its task (`--task`) is not lost: the note says it is tried again when the ledger changes, and each time the ledger changes (a task planned, moved or removed), the service records it again by the same path as a fresh one, at most 20 to a worktree in one pass. A result that names no task is never tried again, since it would be filed under whatever task your worktree's session holds by then: run it again with `--task`. A result refused because its task was on another track is recorded once the task is planned on yours, with nothing to move by hand. Recorded, it moves to `results/taken/` without its `problem`; refused again, it waits for the next change, and your track is told again only when the reason is a new one. `evidence_list` reads the records as before.

**The service runs no project command.** Its image has node, git and a shell, and sets `TALLY_COMMANDS=agent`. There `evidence_run` is not listed (since 0.10.0; before, it only answered the runner line): run a check with the runner line `session_open` gave, such as:

```bash
cd /path/to/your/worktree && sh .temp/tally/run sweep --task 'B2:4 manifest' -- tools/run.sh 'npm test'
```

Run that line in your own shell; the runner records it. `land_run` is not listed there either, since it could only refuse: land with `land_start` (10.3). A server started on the host (the CLI, `tally mcp`, a service run outside Docker) has `TALLY_COMMANDS` unset, which means `service`: `evidence_run` and `land_run` run the command as before.

**A run that could not start is never evidence.** An exit of 127 means the shell did not find a program, and 126 that it could not run it. The runner leaves no result for either, prints why and exits with that code; `evidence_record` refuses them; and `evidence_run` on the host answers `recorded: false` with the log's last line and the runner line.

### 10.3 Land

Landings take turns in one queue per repository, first come, first served.

1. `land_start({ sessionId, files, message, milestone?, task? })` answers a ticket at once: its `state`, its `position` and who is `ahead`; a row at its turn says what it is `running` (`commit 2 of 5, check api, 6 min`, from the turn's commits, those its script has finished and the last check its log names). Leave out `files` and `message` to land the commits the track already has.
2. **In one command** (since 0.13.0, where the service's tick moves the queue): the ticket's `run`, answered at `queued` as at `turn`, is a waiting script the service wrote for the ticket (`<worktree>/.temp/tally/landing/<ticket>.wait.sh`, plain `sh`). Run it once, in the background, and read its output when it exits. It prints a line whenever the ticket's place changes; at the turn it runs the turn's script, with its output, and again if the turn is prepared again because `main` moved; a turn's script that says it is already running is left to whoever runs it, so two copies run one set of checks. It ends as the service says: `landed at <head>: <n> commits` with the recording and any note (exit 0), the problem with the log's path (exit 1), or cancelled (exit 2). It makes no network call: the service writes, beside it, the ticket's state line and a beat on each tick, and its end. If the beat stops for five minutes (the service stopped; two in 0.13.0), it says to call `land_wait` and exits 3. The server over stdio has no tick, so it answers `run` at `turn` only, the turn's script, as before.
3. **Polling**, the older way, works unchanged: `land_wait({ sessionId, ticket, after })` waits up to 30 seconds for the ticket to leave the state named in `after`. Call it again while the state is `queued`. When the state is `turn`, tally has committed the named files, rebased the track onto `main` in a clean checkout, and written a script; run the ticket's `run` command in your shell, in the background if it's long. It tests every commit ahead of `main`, oldest first.
4. Call `land_wait` again.
   - `landed`: `main` was fast-forwarded, the task is recorded, and your worktree is brought up to `main` with its other work kept.
   - `failed`: `problem` names the commit, the exit code and the log. Nothing on `main` changed, the landing's own commit is undone, and its files stay staged.

`land_cancel` takes a ticket out before its turn.

A turn is lost when its script isn't started within 2 minutes (where the service moves the queue, the problem says to run the ticket's `run` when you join the queue, so that it starts at the turn), stops for 1 minute without a result, or runs past 1 hour. The next ticket then gets its turn. If `main` moved while the checks ran, the turn is prepared again and the ticket's `note` says to run the new script.

A landing refuses a commit that changes `docs/records/`: records change only through the tools.

**A renamed file** (since 0.13.0). Name both sides of a `git mv` in `files`. The landing stages each named path the worktree or the index holds; a named path that neither holds and the branch's head has is a removal already staged, and the commit takes it; a named path that nothing holds is refused by name. The same rule holds in `land_run` and `tally land`.

**A track's paths and a landing** (since 0.11.0). A track with `paths` lands only files under them, and the check covers everything the landing brings: the files you name and what your branch holds that `main` does not. A change `main` already holds as the same patch, such as a commit of `main` you cherry-picked or another track's commits after that track landed, does not count, and neither does a change made and undone on the branch (since 0.11.1). A file's name is compared as git gives it. It is made at `land_start` (no ticket is made), when the ticket gets its turn, after the rebase and before any check runs (the ticket fails, and `main` does not move), and in `land_run` and `tally land`, inside the landing lock. A branch that merged or rebased onto a newer `main` brings only its own changes, so `main`'s new files never refuse it. The refusal names the files you named and the files already committed on the branch apart, at most twenty of each, and ends with the way out: `track_edit` with `addPaths` widens a track, which an operator session or a session of its parent track does; where committed files are refused, it adds that a branch whose changes `main` already holds is rebased onto `main`. `land_run` and `tally land` also check what they fast-forward, once the named files are committed. A track with no paths, or with an empty list of them, lands any file.

**The operator checkout and a landing.** A landing is stopped by an uncommitted file in the operator checkout (the repository's own folder, on `main`) only when the landing changes that file. Any other uncommitted file, a plan the coordinator is editing for example, is left as it is and stops nothing. The check is made three times, and each refusal names the files and the folder:

- at `land_start`, against the files you name and the commits your track already has, so no ticket is made;
- when the ticket gets its turn, after the rebase, before any script is written;
- after the checks pass, right before the fast-forward: the refusal says the checks passed, so land again once those files are committed or stashed.

`land_start` is also refused at once while the operator checkout is off `main`, naming the branch it is on, or in the middle of a merge or a rebase. `ledger_check` and an operator's brief answer `checkout: { branch, changed, total }`: what is uncommitted there, the records left out, twenty names at most. In a terminal the same is:

```bash
git status -- . ':(exclude)docs/records'
```

**Checks, the tip, and a cancel.** Where the config lists checks by path, each commit of your landing runs the checks its own files choose; a commit no check covers is refused before any check runs, so add a check that covers it. `land_start` with `check: "tip"` checks only the last commit, with every check your landing's files choose, and its record says so (a repository may refuse it); give it the milestone and task, since the task's record is where the mark lasts, or, since 0.14.0, name a planned task in every commit it brings (the branch's own commits and the new commit's message) with a `Task` trailer: it is then taken with no milestone and task, its own recording records each named task with the mark, and a commit that names nothing, or names what the ledger lacks, refuses it at `land_start`, by name. `under` without a milestone and task takes the same rule; `deferred` does not, since such a landing may hold several tasks. A landing with no task that checks each commit records, at its end, the tasks its commits name in their trailers. A commit that changes no file is landed with no check, and the log says so. `land_cancel` stops a landing even at its turn: your commit is undone, and the script runs no more commits and stops the check that is running, first with TERM and ten seconds later with KILL, along with what that check started in its own process group. It cannot stop what the check started elsewhere (a container, a server, a daemon that left the group), and where `setsid` is missing it stops only the check's own process and says so in the log; `commands.landing.stop`, if the repository sets it, runs once after a cancelled or failed turn, for those.

### 10.4 What the other tracks are doing

- **Overlaps.** The answers of `session_open`, `task_claim` and `land_start` carry `overlaps` when another track has changed a file yours also changes: the file, the track and who is on it.
- **Built, waiting** (since 0.14.0). A task not landed that a commit on an open track's branch names in its `Task` trailer, a commit the branch brings that `main` does not hold as the same change, is built: `{ commit, track, at }`, the newest such commit. It is read when the board is, stored nowhere: on the task's row in `board_get`, as a line under its milestone on the board, in the milestone's count (`builtCount`; `3 of 25 tasks landed, 20 built` in the standing block and `tally status`), and in `context_pack` at the milestone and task levels. A stage's share does not count it. After the landing the task reads landed.
- **Hand-offs.** `handoff_read({ track, history? })` answers the track's current note and its earlier ones, oldest first. They can be long: with `history: 0` it answers the current note alone, and `earlier` counts the notes left out; `history: 2` adds the two latest earlier ones. Ask for `history: 0` unless you need to see how the hand-off changed. Left out, the answer is as before.
- **Notes.** `note_post({ sessionId, to, kind, text, paths?, task? })` leaves a note of at most 600 characters for `"all"` or for the tracks named. The kinds are `heads-up`, `request`, `answer` and `finding`. `note_reply` answers one, `note_done` closes it, and `note_list` lists them.
- **The inbox.** Every tool answer carries, under `inbox`, what is new for your session since its last call:
  - notes and replies, among them the note a landing leaves when it clears a wait of yours
  - the operator's answers
  - commits on `main` that changed a file your track changed
  - your landing ticket's changes
  - runs taken in or set aside
  - a context entry another track added or retired for the files you work on
  - a commit on `main` that no record names, with how to record it (`task_land` for a task's commit, `task_other` for any other). The session on `main` is told about a commit made there by hand; a track is told about its own landing that named no task. With no session on `main`, every session is told

  Each item is delivered once. `inbox_get({ sessionId, since })` reads the inbox again from a time.

### 10.5 Open a track for a helper

A track is a branch and a worktree. The config names the standing ones, and an agent opens the rest.

- **`track_open({ sessionId, name, purpose, parent?, on?, paths?, plan? })`** makes the branch `track/<name>` at `main`'s tip (with `on`, at that open track's head) and a worktree for it under the repository's `.temp/worktrees/` (or the config's `worktreeRoot`), and writes the runner there. The answer carries the absolute `worktree`: start the helper in that folder and have it call `session_open` with it. A track opened with no `paths` may land any file, and since 0.13.0 its answer says so in `notice`, with the way to give it paths (`track_edit` with `addPaths`).
  - **A lane's tasks** are planned in the same call with `plan: { milestone, tasks }`, `tasks` as `task_plan` takes them. They go on the new track, so the lane's session can claim them and its runner's results are recorded; the answer's `planned` is the sentence `task_plan` would answer. What can be refused (a milestone that does not exist, is built or is in a closed phase, a task covering what the milestone does not deliver) is checked before the branch is made, and then nothing is made. If the plan fails once the track is made, the track stays open and `planProblem` says why; plan the tasks with `task_plan` and `track`. Who may pass `plan` is who may call `task_plan` for that track.
  - **`task_plan` from an operator session with no `track`** plans the tasks on the main branch's track, as before. While a track opened with `track_open` is open, its answer carries `notice`: the tasks are on main's track, which tracks are open, and that `track` plans them on a lane.
  - An operator session opens any track. A track's session opens only a child of its own track, and may then write that child's tasks, evidence and hand-offs.
  - **A track on another** (since 0.14.0). `on` names an open track whose work the new one builds on: its branch starts at that track's head, and the track keeps `on`, which `track_list` and the board show. An operator session opens one on any open track, a track's session on its own only (what it opens is its child, with its parent's paths unless it names narrower ones). `on` is not `parent`: `parent` decides who may write the track and how wide its paths may be, `on` where its branch starts; a call may give both. Its landing is refused, at `land_start` and in `land_run` and `tally land`, while the base has a commit `main` does not hold (`web stands on api, which has not landed; land api first`). Once the base has landed, under new hashes, it lands as any track and brings its own commits only. A base that is no longer open holds nothing back, and `land_start` says so in `notice`.
  - `paths` limits what the track may land: folders and files, from the worktree. Each is stored in its normal form, with no surrounding space, no leading `./` and no closing `/`, so `web/` is stored as `web` (since 0.11.0; a path stored with a slash before then works as it stands). A pattern (`*`) is refused, and so is a path that names the whole worktree (`.`): leave `paths` out for a track that may land any file. `track_edit` with `addPaths` reads them the same way. A child takes its parent's `paths` when it names none, and can't go wider.
- **Every track lands on `main`** through `land_start`, child or not. Nothing lands into a parent's branch.
- **`track_close({ sessionId, name })`** removes the track's landing checkout, worktree and branch, and marks its record closed. Build output in the worktree (`node_modules`, `dist`, caches, logs) is deleted with it, and the answer names it in `cleaned` (at most twenty names, and `total`). What the agent kept under the worktree's `.temp/` is moved to `<repo>/.temp/closed/<track>/` and the answer says where in `kept`; `cleaned.what` says in a sentence what was deleted and what was kept; a second track of the same name gets the close time in its folder's name. Only files, folders and symbolic links are kept, a link as a link whether or not its target is there; a named pipe, a socket or a device is skipped, and `skipped` gives how many and the first five, by path inside the worktree. A folder that holds nothing but folders and skipped entries is not kept. When `commands.tmpdir` names a folder under the worktree's `.temp/` (other than the track's own notes folder itself), that folder is left out, and `leftOut` gives its path. Before it copies anything, the close adds up what it would copy and refuses, with nothing written, when that would leave less than 1,024 MB free on the disk of `<repo>/.temp/closed`; the refusal gives both numbers and says to free space or delete from the worktree's `.temp/` what need not be kept. A copy that fails part way leaves nothing behind. Before it copies anything, the close makes every folder under the worktree writable by its owner, since git cannot remove a folder its owner cannot write, and the kept copy's folders are writable too, so it can be deleted; a folder with entries in it that tally can neither write nor make writable (one another user owns, say) refuses the close, naming the first five with the total, and so does a worktree locked with `git worktree lock`. Once git has started to remove the worktree, the kept copy is never discarded: if the removal fails, the refusal says where the kept copy is. The track's own notes folder is read through a symbolic link when it is one. It is refused, with nothing removed, while the track has an open session, an open child, a claimed task, a landing in the queue, uncommitted work (a changed tracked file, or a file git neither tracks nor ignores), or commits not on `main`. The refusal names them. A track `config.json` lists is refused too, and the refusal says how an operator session retires it: it takes the track out of the config's tracks with `repo_configure`, moves what it wants kept from the worktree's `.temp/` to the repository's `.temp/closed/`, and removes the worktree and the merged branch with git.
- **A landed track that sits idle is closed by the service.** When tally opened the track, its ledger has at least one task of it and every one is landed, its branch is not ahead of `main`, its worktree is clean, and it has no session, claim, queued landing or open child, then once it has rested for `worktrees.idleMinutes` (60 unless the config says) it is closed the way `track_close` closes it. The rest is counted from the later of its last landing and its last session ending. The parent track, or `main`, gets one note saying where the notes went, and what was skipped or left out. If uncommitted files block it, the same reader is told once, naming them. If the close itself fails, tally remembers it in its own state (when it first and last failed, how many tries, the first error and the latest) and tries again no sooner than 5 minutes after, then 10, 20, 40 and 60 minutes after each next failure; after the sixth it does not try again by itself. The same reader is told twice at most: at the first failure, with the error and when tally tries again, and at the sixth, that tally has stopped and that `track_close` closes it once the cause is gone. While the failure stands, the board's problem for the repository names the track, the tries, the first error, the latest where it differs, and the next try or that there is none; and the service writes each new problem of a repository once to its output (`docker logs`), naming the repository, and one line when it has none again. A close that succeeds, by tally or by `track_close` (which the failure never holds back), and a session ending on the track forget it; the session's end also starts the idle time again. `worktrees: { keep: true }` in the config turns this off. A track listed in `config.json` is never closed this way. A session that opens in the folder of a closed track is told the track was closed, when, and that new work needs a new track.
- **`track_list`** lists every track: its branch, worktree, parent and purpose, where it comes from, and whether a session is open on it.

A session that makes no call and records no run for four hours is closed, and its claims are released. `sessions.idleMinutes` in the config changes the time, and since 0.13.0 `sessions.operatorIdleMinutes`, optional beside it, gives operator sessions their own (without it they end after `sessions.idleMinutes`, as before). A later call on it is told that it expired, when, after how many idle minutes and past which limit (`…after 241 idle minutes, past its limit of 240 (sessions.idleMinutes)`); one on a session that was closed is told when (since 0.11.0; the service keeps the newest 200 endings of each repository). An id never seen is told to open a session, as before.

### 10.6 Checks chosen by path

With `commands.checks` in the config, a landing runs only the checks its changed files call for:

```json
"commands": {
  "checks": [
    { "name": "core", "command": ["cargo", "test", "-p", "core"], "paths": ["crates/core"] },
    { "name": "web", "command": ["npm", "test"], "paths": ["ui/**"] }
  ]
}
```

- A path with no `*` is a folder or a file: `crates/core` matches everything under it.
- A path with `*` is matched against the whole file path. `ui/*` matches `ui/a.ts` and not `ui/src/a.ts`; `ui/**` matches both.
- The turn's script runs each chosen check for each commit, in the list's order, and stops at the first failure. The log marks where each check starts.
- A landing that changes a file no check covers is refused, so nothing lands unchecked.
- With a `checks` list, the queue runs neither `commands.test` nor a track's own `test`. Without one, it runs those as before.

### 10.7 A ledger that shows its gaps

- **What a milestone owes.** `milestone_add` takes `delivers: [{ id, what, paths? }]`, and `milestone_edit` with `delivers` adds to a milestone that exists (since 0.12.0; an id it already has is refused, and `drop` and `delivers` may be given together). Both are the operator's.
- **What a task covers.** In `task_plan`, a task is its name or `{ id, brief?, paths?, covers? }`: what to do, the files it expects to touch, and the deliverables it covers.
- **A wait on a task.** `task_wait` with `on: "MILESTONE:TASK"` waits on that task. The wait clears itself when the task lands, and the track that waited is told in its inbox.
- **Landed in part.** `land_start` and `task_land` take `deferred: [{ what, to? }]`: the parts that didn't land, and the task that will finish each. The board shows the task as landed in part until those tasks land. A part can be parked instead (10.13).
- **The check.** `ledger_check` answers two lists. `scope: "mine"` keeps only your track's.
  - `missing`: the commits on `main` no record names.
  - `named` (since 0.14.0): the missing commits whose `Task` trailer names a milestone or a task the ledger does not have, `{ total, shown }` with the newest ten, each with its names and why; the text says them in one line, and `tally ledger check` prints it.
  - `passed`: the commits it passes over, `{ total, shown }` with the newest ten. A commit no record names that changes only files under the records folder, such as a release script's commit of a waiting log file, is not missing, whatever its subject; the answer's text says how many were passed over. `tally ledger check` prints the same line.
  - `gaps`, each a sentence: a deliverable no task covers, a wait on a task that isn't in the ledger, a deferred part neither left to a task nor parked, and, where reviews are required, a landed task without a clear review (10.12).
  - `parked`: how many parts are parked, so the number shows without being a gap.

A writing tool's answer carries `done: true` and `records`: the records commit, or `"waiting"` when the change is on disk and goes in with the next records commit.

The list tools take filters, so an answer stays small:

| tool | filters |
| --- | --- |
| `question_list` | `ids` (`Q-24`, `Q-024` or `24`), `group`, `limit`, `history` |
| `decision_list` | `ids`, `group`, `limit` |
| `review_list` | `milestone`, `task`, `track`, `state`, `limit`, `fields` |
| `deferred_list` | `state`, `milestone`, `track`, `decision`, `owner`, `limit`, `fields` |
| `evidence_list` | `kind`, `since`, `limit`, `fields` |
| `board_get` | `scope`, `rows`, `fields` |
| `note_list` | `state`, `since`, `limit`, `everyTrack` |

**An answer is never larger than 25,000 characters.**
- `evidence_list` answers the 20 runs started last unless `limit` says otherwise, and `matched` says how many there are.
- `board_get` answers every milestone, and a large build's whole board is cut. With `rows: "open"` it answers only the milestones not finished, and `finishedRows` counts the rest: ask for that unless the question is about finished work. Since 0.13.0 it answers `overlaps`, the files two open tracks change (each with the tracks, at most twenty, and `total`), which `fields` selects or leaves out like any key; with `scope: "mine"`, those of your own track. The board shows the same list at the top of its branches panel.
- A longer answer from any tool is cut: its longest list keeps its latest items, `truncated` says which part was shortened and from how many, and a last line names the arguments that narrow that tool.
- Answers are compact JSON.

**A tool refuses an argument it doesn't have**, by name, so a mistyped argument is never silently ignored. A text longer than its parameter's limit is refused naming the parameter, its limit and the length given (`summary holds at most 1000 characters; this one has 1001`), inside the MCP library's own words for an invalid argument (`MCP error -32602: Input validation error: …`). A `report` or a `logPath` that does not exist is refused with the path it was read against: a relative path is read against your worktree, and the refusal names the absolute folder accepted from any session, the main checkout's `.temp/`. Since 0.11.0 a run's log, a review's report and a manual check's attachment are accepted from the same two places, the session's worktree and the main checkout's `.temp/`, and a file elsewhere (or a link that leaves both) is refused in one sentence that names both with their paths. Every tool also carries a title and hints for the client: whether it only reads, whether it removes or overwrites, and whether calling it twice changes anything.

### 10.8 Context as records

A repository whose config says `context: "records"` keeps everything a session needs to know as JSON records under `docs/records/context/`, served through the tools. No Markdown file is context there. A repository added in the sidebar starts that way.

- **Reading.**
  - `context_get({ ids?, kind?, paths?, tags?, query?, since?, limit?, fields? })` answers entries. `paths` asks for what applies to those files; a folder ending in `/` or a glob asks for everything under it. `since` asks only for what was added or retired after a time, so a session that resumes reads the difference.
  - `task_claim` answers the entries about the task's own `paths`.
  - `context_pack` is built from records alone.
- **Writing.**
  - `context_put({ sessionId, kind, title, text, paths?, tags?, refs?, replaces? })` adds an entry. The kinds are `rule`, `convention`, `area`, `interface`, `howto` and `finding`. A title is at most 120 characters and a text at most 2,000; a longer subject is several entries.
  - An entry is never edited. To change one, add its successor with `replaces`, or end it with `context_retire({ sessionId, id, why })`.
  - Any session writes a convention, an area, an interface, a how-to or a finding. Rules, `project_set` (the project's purpose, stack, layout and glossary) and `repo_configure` (the config) are for an operator session. A track that wants a rule asks with `question_add`.
- **Rules.** A rule has a `section` (`authority`, `safety`, `working` or `once`) and a `source` (whose word it is and when, such as `the operator, 2026-11-14`, or a decision's id): `context_put` with `kind: "rule"` needs both, and refuses them on any other kind. Breaking a `safety` rule fails the work, whatever the tests say.
  - **`rulebook_get({ section?, waiting?, fields? })`** answers the rules in force in rulebook order (authority, safety, working, then doing each thing once), how many still wait, and which rules of tally's template this repository has never had. Call it again after a compaction.
  - **`rulebook_adopt({ sessionId })`** (operator session, on the operator's word) brings tally's template: 29 short rules. It adds each rule the repository has never had, so a rule that was tailored or retired never comes back and a second call adds nothing. It is refused where the rules are a Markdown file.
  - **`rule_tailor({ sessionId, id, source, title?, text?, section?, paths?, tags?, refs? })`** (operator session) writes a rule's successor and retires the old one. What is left out stays as it was, so `source` alone keeps the rule as written. Nine template rules carry a question (`tailor`) only the project can answer: an operator session's brief lists them under `tailoring` until each is settled with `rule_tailor` or ended with `context_retire`.
  - The brief carries each rule as `{ id, section, title, text }`, in rulebook order, and the size cut spares `brief.rules`.
- **The activity log.** Each write a tool makes is one event under `docs/records/log/`: when, the session, its track and agent, the tool and its target. A decision or a question written with the `tally` command is one event too, under the session `cli` on the main branch, its agent the command's `--by` or `cli`. `activity_get({ since?, track?, limit? })` tells a session what happened while it was away.
- **The build log** takes fields: `buildlog_append` with `built`, `verified`, `decided`, `corrected` and `open`, with or without Markdown.

**A new repository's first session.** A repository added in the sidebar has a default config and an empty context. The first operator session's brief lists what is `missing`. That session reads the code, sets the checks with `repo_configure`, and writes the project, its areas, its how-tos and its conventions. Until a check is set, the default one fails by design, so nothing lands unchecked.

### 10.9 The `tally` command

With `TALLY_URL` set (`export TALLY_URL=http://127.0.0.1:47560`), every `tally` command is carried out by the service, so there is one writer. `tally land` joins the same queue as the agents' landings, runs the ticket's `run` in your shell at the turn (since 0.13.0 the waiting script, which runs the turn's script and waits for the end; a host build of 0.12.1 runs it the same way), and waits for the result. A landing on a task that is not planned takes `--add`. Without `TALLY_URL` the command works on the files itself, which is right only for a repository the service doesn't serve.

`tally repo add PATH [--name NAME]`, `remove NAME`, `default NAME` and `list` manage the list of repositories from a shell. The board's sidebar does the same.

**A build that is older than its source says so.** `npm run build` ends by writing `packages/cli/dist/build.json`, the version it was built at and when. A `tally` command run from a `dist` whose stamp names another version than its `package.json`, or that has no stamp, prints one line on the error stream (the version it was built at, the source's, and that `npm run build` rebuilds it) and then does what it would have done, with the same output and exit code. `tally version` prints the source's version, the build's and when it was built, and, with `TALLY_URL` set, the service's (its `/api/health` answers it); its last line says which differ, and it exits 1 when the build is not the source's version.

### 10.10 What a build leaves on disk

Everything a build makes stays inside the repository's own `.temp/`, which git ignores (`startRecords` adds it to `.git/info/exclude`, and every worktree shares that file):

| path | what | written by |
| --- | --- | --- |
| `<repo>/.temp/worktrees/<track>/` | a track's worktree, on branch `track/<track>` | `track_open` |
| `<worktree>/.temp/<track>/` | the session's scratch: plans, notes, logs and throwaway scripts (`session_open` and `track_open` answer it as `scratch` and make it) | the agent |
| `<worktree>/.temp/tally/run` | the runner script | `track_open`, `session_open` |
| `<repo>/.temp/tally/logs/<track>/` | the log of each run made through the runner; it is in the repository's own folder, so it outlives the worktree | the runner |
| `<worktree>/.temp/tally/results/` | a run's result, until the service takes it in | the runner |
| `<worktree>/.temp/<track>/landing/` | the landing's clean checkout | the landing |
| `<worktree>/.temp/<track>/tally/landings/*.log` | a landing's test log, when tally runs the tests | `land_run` |
| `<repo>/.temp/closed/<track>/` | the notes of a closed track, moved there from its worktree's `.temp/` (build output is deleted with the worktree) | `track_close`, the service |
| `<repo>/.temp/closed/cycle-<n>/` | the closed tracks' notes, grouped when cycle `n` closes: each track archived with it moves its folders there under their own names | `cycle_close` |
| `<repo>/.temp/tally/trials/<name>/` | a trial's checkout, on branch `trial/<name>`, until `trial_end` | `trial_start` |
| `<repo>/.temp/tally/state/` | sessions, claims, the landing queue and open trials (a `locks.json` an older build wrote is left there, unread), only for a repository served alone with `--repo` | the server |

The service keeps its live state in its own data volume, outside every repository.

- `repo_configure` refuses a `worktreeRoot` that is not `.temp` or under it (`.temp/lanes` is fine, `lanes` is not). A config written earlier that holds another root still reads.
- A run's `TMPDIR` is not moved by default: a Unix socket path past 108 characters would break test suites that open sockets in a nested worktree. A repository that wants it under `.temp/` sets `commands.tmpdir` (`{track}` is replaced), for example `.temp/{track}/tmp`. A track's close leaves that folder out of the notes it keeps (10.5).

### 10.11 Phases, and records committed once per phase

A phase is a stage: a stretch of work with one goal, closed as a whole. The tools say `phase`; the config's `stages` and a milestone's `stage` keep their names.

- **`phase_add({ sessionId, id, name, goal, weight, decision? })`** (operator session) adds a phase to `docs/records/phases.json`. It joins the repository's stages at once, so `milestone_add` takes its id as `stage`. `goal` is a sentence; `decision` is the id of the decision that approved its plan.
- **`phase_list({ state?, sessionId?, repo? })`** answers each phase with its goal, decision, state (`open` or `closed`), how many of its tasks are landed, and `left`: up to ten sentences saying what still stops an open phase from closing, the four kinds in this order: tasks not landed, commits on `main` the ledger does not record, gaps `ledger_check` lists in the phase's milestones, and landings in the queue. It runs the checks `phase_close` runs and writes nothing. Report `left` to the operator before asking to close a phase.
- **`phase_close({ sessionId, phase, summary })`** (operator session, and only on the operator's word: a phase's end is their gate) refuses, with nothing written, while a task of the phase is not landed, while `ledger_check` lists a commit on `main` no record names, while it lists a gap in one of the phase's milestones (a deliverable no task covers, a wait on a task not in the ledger, a deferred part neither left to a task nor parked, or, where reviews are required, a landed task without a clear review), or while a landing for one of its tracks is in the queue. Otherwise it closes each track tally opened whose tasks all belong to the phase (the way `track_close` does; one that cannot close is named in `tracksLeft` with the reason and does not stop the phase), writes the phase's closing fields, tells every open session in one line (`phase G was closed by <agent>: <summary>`), and commits everything waiting under `docs/records/` as one commit: `records: phase G closed, <n> record files`, with the summary as its body. The answer carries `withoutBuildLog`, the phase's milestones with no build-log section, for a project that keeps one: told, never refused, and left out when every milestone has one. Whether a project records a phase's close in its build log or in its plan is that project's rule. If a landing has its turn the commit waits (`waits`) and is made after it. If the commit fails the phase stays closed and `problem` carries git's words.
- **A closed phase stays closed.** `milestone_add` and `task_plan` refuse it: later work goes in a new phase.
- **`records_commit({ sessionId, why })`** (operator session) commits what waits now, for the day the operator pushes in the middle of a phase. Its subject says how many files and why, when that fits in 70 characters; a longer one is cut at a phrase, and the whole sentence goes first in the commit's body. Every records commit keeps its subject to 70 characters this way. With nothing waiting it answers `{ commit: null, files: 0 }`. It is refused where `records.commit` is false.
- **What waits is visible:** `ledger_check` and an operator session's brief answer `recordsWaiting: { files, since }`, and `session_close` answers `records`, a sentence saying what happened to the records under the repository's mode.
- **A close after a records commit leaves nothing behind.** A session that committed the records (`records_commit`, `phase_close` or `cycle_close`) and then closes, with nothing waiting but lines of the activity log, has those lines committed by its close, as `records: activity log, closed after a records commit`; `recordsCommit` names that commit. With any other record waiting, the close commits nothing, as before.

**When records are committed** is one of four modes, read from `records.commit`, `records.batch` and the new `records.commitAt`:

| `commit` | `batch` | `commitAt` | mode | records are committed |
| --- | --- | --- | --- | --- |
| `false` | any | any | `never` | never by tally |
| `true` | not `true` | any | `each` | at each write |
| `true` | `true` | absent | `rest` | when the last session closes, when a landing finishes, and on a write with no session open |
| `true` | `true` | `"phase"` | `phase` | only by `phase_close` and `records_commit` |

A repository added in the sidebar starts in `phase` mode. A repository already tracked keeps its setting until its own operator session changes it with `repo_configure`. A records commit still waits while a landing has its turn and is made under the landing lock.

### 10.12 Reviews

A review is a record of its own, in `docs/records/reviews.json`, not a run of kind `evidence`.

- **`review_record({ sessionId, milestone, task, commit, reviewer, verdict, blocking, findings?, summary, follows?, clears?, report? })`** records one. `commit` is what the reviewer read (a hash or a ref, read in your worktree). `reviewer` is who reviewed, not the agent that built the work. `verdict` is `land` (nothing blocks), `fix` (land once the blocking findings are fixed), `stop` (not as built) or `waived` (this task needs no review; an operator session's alone). `blocking` is 0 for `land` and `waived`, at least 1 for `fix` and `stop`. `findings` counts in your own words, such as `{ medium: 1, low: 7 }`. `follows` names the review this one follows up, for the same task; one that names another task's review is refused and says to give it in `clears`. `report` is a file in your worktree or under the main checkout's `.temp/`, kept by its path and hash.
- **`clears`** (since 0.11.0), on a `land` review only: up to ten reviews of other tasks whose findings this review closes, for a fix that landed as a task of its own. Each must block (`fix` or `stop`), be its task's newest review, in the current cycle, and not be cleared already; and, since 0.11.1, your session must be one that may write that task's track (an operator session, a session of that track or of its parent). A refusal names the reviews that block now, or the task's newest, or the closed cycle that holds one, or who may clear it. The answer's `cleared` names each review with its milestone and task, and each cleared review keeps `clearedBy`, so a cycle's close keeps the clearing whichever milestone it archives. A clearing stands when the task that cleared is later reviewed `fix`: a finding that came back is a new blocking review of the task it is in.
- **A task's state** is its newest review's: `none`, `clear` (`land` or `waived`) or `open` (`fix` or `stop`). A task whose newest review blocks is `clear` once a later `land` review names that review in `clears`; that review then carries `clearedBy` (`review_list` and the task's `context_pack` show it), and a newer blocking review of the task opens it again.
- **`review_list`** answers reviews newest first, and, where reviews are required, `needing`: the landed tasks without a clear review.
- **Turning reviews on** is the operator's: `repo_configure({ config: { reviews: { required: true } } })`. `from` is filled with the present time, so only tasks landed from then on count. With reviews required, a landed task without a clear review is a gap in `ledger_check`, shows in the board's notes, and stops `phase_close`. A landing is never refused for it; `land_start` only says so in the ticket's `note`.

### 10.13 Parked parts

A deferred part is left to a task (`to`), or parked: `{ what, parked: { why, decision?, owner? } }`. Parking says "not now, on purpose". A parked part is no gap, does not make its task landed in part, and does not stop `phase_close`; the board's notes say `<task>: <n> parked`.

- **Who parks:** an operator session, or a session that may write the task and names a decision in the record. A lane with a leftover it cannot place sends `{ what }` alone, and the operator places it.
- **`deferred_list`** answers every part with its place in its task's list (`part`, from 1) and its state: `unplaced`, `waiting` (its task has not landed), `done` or `parked`. `counts` is over the whole ledger.
- **`deferred_set({ sessionId, milestone, task, part, to | parked })`** moves one part to a task or parks it, and answers it as it was and as it is.

### 10.14 Brief levels

`session_open` takes `brief`: `full` (the default), `work`, `land`, or `order`, a track session's work order (section 10.21). At a role's address (section 10.23) the default is `order`.

| | `full` | `work` | `land` |
| --- | --- | --- | --- |
| for | the first session of a conversation | reopening to keep building | opening only to land or to record |
| project | whole | name and purpose | left out |
| rules | id, section, title and text | id, section and title | left out |
| `rulebook` | `{ rules, changedAt }` | the same | the same |
| your tasks | with their briefs and paths | the same | milestone, id, claim and wait |
| hand-off, entries that apply | yes | yes | left out |
| who else is working | yes | yes | yes |
| open questions | yes | yes | left out |
| what the context lacks | yes | left out | left out |
| operator: rules to tailor | yes | left out | left out |
| operator: records waiting, checkout | yes | yes | yes |

The `land` level's `landing` says how to land and, since 0.14.0, how a commit names its task; it spells the task's own trailer line (`Task: M2:5 the fix`) when the track has one task to land. A level below `full` leaves the rules' text out. Ask for one only when this conversation already holds the full brief, and read `rulebook_get` again when `rulebook.changedAt` is later than the one you hold.

### 10.15 Question ids

A question's id is `Q-<number>` (`Q-24`), computed from its row. `question_add` answers it, `question_list` puts it on every row, and an id is read as `Q-24`, `Q-024` or `24` wherever one is taken; `tally question answer 24` works as before.

- **A plan's own numbering.** An operator session's `question_add` may give `number`, at or above the next one, so tally's ids line up with a plan's. The numbering may jump forward, never back.
- **Correcting an open question** is done from a shell, `tally question edit Q-24 [--question T] [--meanwhile T] --why W` (the MCP tool left the list in 0.10.0). The question keeps what it said before in `edits`; `question_list` says `edited` and, with `history: true`, gives the edits. An answered question is refused: ask a new one that names it.

### 10.16 Cycles

A repository's work runs in numbered cycles; the current one is what `docs/records/` holds.

- **When it is complete.** Once a milestone is finished and nothing would stop a close, `cycle_list`, `board_get` (`cycle`) and an operator session's brief say "everything planned in cycle <n> has landed: ask the operator whether to close it". Ask; tally closes nothing by itself.
- **Closing.** `cycle_close({ sessionId, summary, said, name?, decision? })` is an operator session's, on the operator's word: put their own words, quoted, in `said`. It is refused, changing nothing, while a landing is queued, main holds a commit the ledger does not record, a milestone with landed work is not finished, a track you opened is neither waiting on work not started nor closable, a milestone not started sits in a closed phase, or nothing is finished; `cycle_list` names each blocker. The finished work moves to `docs/records/cycles/cycle-<n>/`, the tracks that can close are closed, and one commit is made: "records: cycle <n> closed". A track whose close is refused there (its notes would leave less than 1,024 MB free, or a folder of its worktree cannot be made writable) stops the cycle's close: the refusal names the track, gives its reason and the tracks closed before it, which stay closed, and calling `cycle_close` again once the cause is gone closes the cycle. `cycle_list` does not list these among its blockers.
- **What stays.** Milestones not started, with their planned tasks; open tracks, open phases and the closed stages the config lists, and open notes; every decision, question, rule and context entry; every counter, so the next review or note takes the next number. A milestone's id is never used again: `milestone_add` refuses one a closed cycle holds.
- **Reading a closed cycle.** `cycle_list` with `n` answers it whole. `board_get`, `evidence_list`, `review_list`, `handoff_read`, `track_list`, `phase_list`, `activity_get`, `note_list` and `deferred_list` take `cycle` and answer as that cycle was at its close. The Cycles page shows them too.
- **Before the first close.** An older build of tally (0.6.1, or a host command line built before 0.7.0 that writes the records beside the service) reads what 0.7.0 writes but drops a deliverable's `dropped`, a track's `widened` and a run's `label` and `scope` when it next writes their file, does not see closed cycles, and does not refuse a milestone id a closed cycle holds. Ask the operator to rebuild the host's command line, or point it at the service with `TALLY_URL`, before you use these.
- **While a close runs.** A write you make meanwhile waits for the file it needs and is kept, in the current cycle or the closed one, never lost. A run, a check made by hand, a review or a build log section for a milestone the close archived is refused once the close is done, naming the cycle; a runner's result for such a milestone is refused once and not tried again.
- **An interrupted close** is finished by the next tool call on the repository, the next writing command or the service's next pass. Until it can be, a tool or command that writes is refused with "a cycle close is being finished: try again in a moment", or with the reason it could not be finished: wait a moment and call again, and tell the operator if the reason repeats. Reads still answer.
- **When a close could not be finished,** the reason names the record file it could not read. Mend that file (it is JSON the close could not parse) and call again: the close finishes itself, and the writing tools work again. Never delete `docs/records/cycles/cycle-<n>/closing.json` by hand: the records then hold a close carried out in part, and in the records modes that wait to commit, other records wait uncommitted beside it. A close that has not begun refuses at once, naming the file, with nothing written and no track closed.

### 10.17 Changing a milestone or a track

- `milestone_edit` (operator): a new `name`, a `waits` line (null clears it), or `drop: [{id, why, decision?}]`, deliverables that will not be built, which `ledger_check` then no longer lists. A deliverable a landed task covers cannot be dropped.
- `milestone_remove` (operator): a milestone with no landed, claimed or queued task goes with its planned tasks; its run records stay, and the tracks that waited on it are told.
- `track_edit` (operator, or a session of the track's parent): `addPaths` widens a track `track_open` made, no wider than its parent; `purpose` replaces its line.
- `track_open` and `track_edit` answer `declared`: the open tracks whose declared paths overlap this one's. Nothing is refused for it; agree an order before you both change a file.
- `track_close` with `endSessions: true` ends the track's sessions that hold no claim, but only when nothing else stops the close: a commit not landed, uncommitted work, a queued ticket or an open child refuses first, and no session is ended.

### 10.18 A review's own text

`review_record` takes `text`, the whole review, at most 20,000 characters, in place of a `report` file: tally keeps it as `.temp/tally/reviews/<review id>.md` in the repository and records that file as the report. `summary` is still required.

### 10.19 What tally counts

tally counts the calls each tool receives, and nothing else: per tool, the calls, those refused, cut or refused by the schema, the days with a call, the calls by scope and repository, and `lastRefused`, when the latest refusal came and its first 200 characters. No argument or answer of a call, and no session id, is kept, with one exception: `lastRefused` is the latest refusal's first 200 characters as tally answered it, which may quote a name the call gave (a task, a track) or another session's note; a session id in it is kept as `<session>`. Nothing of it is in git. A `usage.json` that cannot be read never stops a server: it is set aside beside itself under a dated name and counting starts again. `tally usage` prints the ranking (`--json` for the data; with `TALLY_URL` it asks the service), `GET /api/usage` answers it, and the Overview page shows "Tools by use", with the tools never called and the characters they cost in every session's tool list.

### 10.20 A decision on the operator's word

- **Only an operator session records one,** with `decision_record`, and only when the operator said it: put their own words, quoted, in `said`. A decision you reached yourself is not one; as a track, ask with `question_add`. An id belongs to the repository (since 0.13.0): one that another group already holds is refused with that group and the next free id of its form, by `decision_record`, `tally decision add` and the board's add alike (the last two since 0.13.1); ids already held twice stay readable, and each is replaced within its own group at every door.
- The id is the next `DEC-<n>` unless you give one (where the group's ids are of another form, give it: the refusal names the next free id of each form the group uses); an existing id needs `replaces: {why}`, and the old text is kept. `accept` lists what must be true for it to count as built, and `paths` the globs it governs.
- It stays **unconfirmed** until the operator confirms it on the board (Confirm, or Not mine). A row says at once what its button did and turns its buttons off until the board redraws, which it does when any record changes, committed or not; a row's mark on its way holds back that row only. A row already marked not yours offers only Confirm. Confirming a decision already confirmed, or marking one already marked not yours, changes nothing and answers `already: true`, and the row keeps its buttons. `decision_list` with `unconfirmed: true` lists those waiting; an operator session's brief counts them and names the disputed. A disputed decision is a problem on the board until it is replaced or its status says withdrawn.
- `decision_status` sets a status and state; `question_answer` answers an open question with a decision's id, and `said` keeps the operator's words.

### 10.21 Tasks that cite records, and the work order

- When you plan a task, `cites` names the records it is built to (decisions, rules and other context entries, questions, notes, reviews, by id, such as `rule-6`) and `accept` says what done looks like. An id no record has is refused, and one written another way (`rule 6`, `Rule6`) is answered with its form.
- A track session that opens with `brief: "order"` gets its **work order**: its tasks, the cited records word for word (`cited`), the rules with the text of authority and safety rules and of any rule cited, the entries about its paths, and the sessions whose changed files overlap its own. A record that changed since says what changed; one too large to fit is named in `citedLeftOut`, with how to read it. Since 0.14.0 it carries `trailer`, how a commit names its task, spelled for the task when it holds one, and, for a track with paths, `history`: the eight newest rows of `covering`'s `tasks` for them, the first thing left out when the order does not fit (`historyLeftOut`).
- **A record wins over a brief that restates it.** Where they differ, say so to the main track before building: `note_post`, kind `request`, with `record` set to the record's id.
- `ledger_check` and an operator's brief name `decisionsToMark`: decisions not yet built whose citing tasks have all landed. Setting their status is the coordinator's.

### 10.22 What covers some files

`covering` answers, for a diff (`range: "<base>..<head>"`) or for files and folders (`paths`), the decisions whose paths match, the context entries about them (rules first), and with `task` the records it cites. `unplaced` counts decisions that carry no paths, which no file can match, so an empty answer is not read as nothing applying.

Since 0.14.0 it also says why a file is as it is. `tasks`: the commits on `main` that touched the files, newest first, each mapped to its record by the ledger's own commits (a task's `commit` and `also`, and the commits recorded as other), one row a task, `{ task, commit, on, cites? }`, a commit recorded as other with its note, a task a closed cycle archived with its `cycle`; fifteen at most, with `tasksTotal`, from the newest 300 commits that touched them. This reads the records, so it covers history from before trailers. `tracks`: the open tracks whose branch or worktree changes any of the files, with those files. A decision's and an entry's text is one line, cut at 160 characters and ending in `…`; `whole` says so once, and `full: true` answers them whole.

### 10.23 A builder's and a reviewer's address

Register a building session at `/mcp/builder` and a reviewing one at `/mcp/reviewer` (or `/r/<name>/mcp/builder` and `/r/<name>/mcp/reviewer`): each lists only its role's tools, opens with the work order, and carries the role's protocol as the server's instructions. `repo_list` answers each role's tools and the names an allow-list takes; `GET /api/roles/<role>` answers the protocol and a sub-agent definition to save where your client reads them; its `tools:` line holds the client's own tools first (`clientTools`: `Read, Write, Edit, Bash, Grep, Glob` for a builder, `Read, Grep, Glob, Bash` for a reviewer), since the client reads that line as the whole allow-list, and then the role's tally tools. `GET /api/r/<name>/roles/<role>` answers the role for one repository, with its own address. The plain `/mcp` keeps every tool.

**Who lands.** A repository's config says so in `roles.builder.lands`, true when absent. Where it is false, the work order (`brief: "order"`) says `lands: false` with a sentence that the coordinator lands the track after review, step 5 of the builder's protocol sends the builder on to its hand-off, `land_start` at a builder's address is refused with that reason, and the agent file `GET /api/r/<name>/roles/builder` answers leaves the three landing tools out of its allow-list. At the plain `/mcp` the coordinator lands as before. A call to a tool the address does not serve (one outside the role's set, `land_run` where no command runs, or a name tally lacks) is answered by the SDK, not by tally: a protocol error `-32602` with the text `Tool <name> not found`, which your client shows as a failed call. Before 0.9.2 it was a refused result reading `MCP error -32602: Tool <name> not found`. Call the tool at the address that serves it.

### 10.24 A check made by hand

`evidence_manual` records what a person did on a device and no command can show: `who` in words, `steps` (1 to 30 lines), `result` pass or fail, and `device`, `build` and `note` if you have them. Attachments, such as screenshots, are files in the session's worktree or under the main checkout's `.temp/`, at most 200 MB each and 10 to a check: tally keeps their path, hash and size and never copies or moves them. Checks are kept per milestone in `docs/records/manual/<milestone>.json`; `evidence_list` counts them as `manual`, and with `kind: "manual"` answers them. A builder's address has the tool.

### 10.25 Releases

- An operator session marks a release with `release_mark`: a `version` such as `1.4.0` (no `/`, no `..`, no leading `-`), at main's tip unless `commit` names an earlier commit on main. A version is recorded once, and releases are marked in main's order: a release on a commit before the latest release's is refused.
- `release_list` answers each release's tasks, computed and never stored: those landed on main after the release before it and at or before its commit, by milestone, from the current ledger and the closed cycles'. `unreleased` lists the tasks landed since the last release. With `releases.notes` in the config, a path holding `{version}` such as `docs/releases/{version}.md`, each release says whether that file is in its commit (`whatsNew`).
- The Cycles page names the releases marked in each cycle. A release whose stored commit is not a commit is answered with its problem, and nothing is asked of git with it.

### 10.26 A trial tree

To check several lanes together before any of them lands, an operator session calls `trial_start` with a `name` and the `tracks`, in the order their commits should go. Tally makes the branch `trial/<name>` at main's tip and a checkout under `.temp/tally/trials/<name>`, and picks each track's commits ahead of main onto it. At a conflict it leaves nothing behind and names the track, the commit and the files.

- Run checks there with the trial's own runner, which needs `--task`: each run is recorded against that task with `trial: {name, head}`.
- A trial lands nothing, and no session opens in its checkout. `track_list` answers the open trials; one left open for more than a day is a problem on the board.
- `trial_end` first takes the results of runs made in the trial, so their records are made, and refuses, naming them, while one is held with a problem. It then removes the checkout and the branch, and nothing tally did not make: a record that names another folder or branch is refused. It refuses while the checkout holds uncommitted work or the branch has commits beyond the picks: move a fix made there to a lane first. If git keeps the branch, the answer says what was left. Run logs stay under `.temp/tally/logs/`.

### 10.27 Hints

None of these refuses anything.

- **The oldest question.** `board_get` and an operator session's brief answer `oldestQuestion: {id, days}` once an open question is older than `questions.nudgeDays` (2 unless the config says).
- **Work built on a question's meanwhile.** Give a task `under`, the open questions whose meanwhile it is built on, with `task_plan`, `land_start` or `task_land`. `question_list` answers such tasks as `provisional` beside each open question, Done marks them, and when the question is answered tally posts one note to the main track naming them, so they are checked against the answer.
- **An order for landings.** `track_list` with `order: true` adds each open track ahead of main with its changed files and the tracks it overlaps, and `landOrder`, a suggestion with a reason for each place: first what others wait on, then the tracks no other overlaps, then the overlapping ones, the smallest first.

### 10.28 Decisions marked for a builder

In a work order's `cited` records and in `covering`, a decision carries `unconfirmed: true` while the operator has not confirmed it, or `disputed: true` once they said it is not theirs; a withdrawn one says so in `changed`. Do not build to a disputed decision: tell the main track with `note_post`. A decision is withdrawn by a status that begins with `withdrawn`, which stores the state `other`; a disputed decision takes no other status through `decision_status` until it is replaced, confirmed or withdrawn. `decision_status` and `question_answer` keep which session made the change (`statusVia`, `via`). The command line's `decision replace --operator` also ends a dispute, as the operator's own hand, and drops `via` and `said`; an agent can type that flag too, so use it only on the operator's word.


### 10.29 Two protocol revisions

From 0.9.2 tally serves two revisions of MCP at every address and over `tally mcp`: the 2025 ones that it served before (2025-03-26, 2025-06-18 and 2025-11-25, opened with `initialize`), and 2026-07-28, which a client asks for with `server/discover` and a `_meta` envelope on each request. A client that asks for 2026-07-28 first, as Claude Code does, stays on it; an older client, or a script that posts a bare call with no handshake, is answered as before, each answer one JSON body. The tools, their inputs and their answers are the same on both; on 2026-07-28 each answer also carries `resultType` and the server's name and version. Tally's tool list changes only with a release, so it declares `tools.listChanged: false` and a client has nothing to listen for: a `subscriptions/listen` is acknowledged with nothing honoured and ended at once. A body over 4 MiB is refused with 413, and a POST that is not JSON with 415, on both revisions. While the service stops, a call already running is answered if it finishes within five seconds; one that arrives meanwhile is refused with 503 and a sentence to call again.

### 10.30 A trial of asking the person (`/mcp/ask`)

`/mcp/ask` serves one tool, `ask_trial`, and nothing else; no other address lists it, and it is not counted. Give it `about`, a question in a sentence, and it asks the person through your client's own dialog, with a yes or no and their own words. It writes nothing and decides nothing. It answers what happened: `asked: true` with `action: "accept"`, `confirmed`, `said` and `waitedMs`; `asked: true` with `action: "decline"` or `"cancel"` and a note that a client with nobody at hand answers cancel at once; or `asked: false` with the reason, where the connection cannot carry a question (a 2025-era request at this stateless address, or a client that declares no form elicitation). A no is an answer, and is not asked again. The answer comes from the question as it was first asked, sealed into the request's state, not from what a second call sends; a state from before a restart, or older than an hour, is refused with a sentence to call again. It exists so the operator can see what each of their clients shows when a tool asks; `cycle_close` and `decision_record` do not ask.

### 10.31 A build line

A line makes heavy commands take turns, so that two builds on one machine do not run at once. Name it in the config, with `repo_configure` from an operator session:

```json
"commands": {
  "test": ["cargo", "test"],
  "lines": [{ "name": "build", "places": 1, "kinds": ["green", "red", "build", "test", "landing"] }]
}
```

- `name` is a short word (lower-case letters, digits and `-`, at most 24); the line lives in `<the repository>/.temp/tally/lines/<name>/`, shared by every worktree. `places` is how many runs it holds at once, 1 to 16. `kinds` are the runner's kind words and `landing`; a kind is in one line at most, and a kind no line names (a format check, say) starts at once. At most eight lines.
- A run of a kind a line names, through the runner (a trial's included) or `evidence_run` on the host, takes a place before its command starts, waits its turn behind older runs if none is free, and gives it back when the command ends: a normal exit, a failure, `INT`, `TERM` or `HUP`. A run that is killed outright cannot give it back; its beat stops, and once it has been quiet for 30 seconds the next run in line takes the place. A waiter that is interrupted leaves the line. A waiter takes the place of a holder whose beat looks quiet only after five of its own rounds in a row have started on time (about ten seconds), counted again from nothing when it starts and whenever one of its rounds starts late, as after the machine wakes: so a holder and waiters that slept together, or the machine woken and put to sleep again, do not make the waiter take a live holder's place. A holder paused alone (its container paused, its process stopped) while the waiters run on cannot be told from a dead one, and its place is taken. A waiter whose rounds keep starting late takes nobody's place, and says so once.
- `landing` among a line's kinds gives the landing's checks a place in that line; it needs nothing under `commands.landing`, and a landing tests as it did before the line. `landing` is the landing's own checks, not a word you run; `land`, the runner's word for a check you make before landing, is an ordinary kind a line may name. The turn's script takes one place for its whole turn, beats while it waits, and its turn's hour is counted without the time it waited; `running` says `waits for the build line, position 2, 6 min`, and `land_cancel` while it waits leaves the line and runs nothing. The direct landing (`land_run`, `tally land` without the service) takes a place for each check it runs.
- A run that waits can outlast a client's time limit on one command: run it in the background and read it when it ends, as the landing's `run` is. `evidence_run` waits inside the call; a call given up while it waits leaves the line and records nothing, and one given up after its command has started is still recorded.
- `board_get` answers `lines` (who holds each place: track, kind, the command cut to 80 characters, since when, its process id, and whether its beat has gone quiet; and how many wait), and the board shows them at the top of the branches panel. A repository whose config names no line answers as before.
- A runner is written when its session opens, and `repo_configure` writes the runner of every open session again when it changes `commands`, saying in `runners` how many it wrote and which it could not. A config edited by hand reaches a session's runner when that session opens again, and a trial's runner keeps the lines it started with.
