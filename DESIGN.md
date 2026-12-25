# Tally: the tracking harness, design

**Status: proposed and approved 2026-11-03 (every recommendation of §12 as written); Phase 1 is built and the first tracked repository was cut over the same day.** This copy names no project: that repository keeps its own copy of the design with its names, paths and locks beside its tracking notes. `tally` is a working name; change it anywhere. **§14 to §18 were approved on 2026-11-12, with every recommendation of §18 as written: one Docker service for many repositories, the agents' improvements, and context as JSON records. None of it is built.**

Tally is one service, written in TypeScript, that holds everything `docs/` is responsible for as records agents read and write through an MCP server and a CLI, shows the whole build live in the browser, and hands each agent session exactly the context its level needs. The code lives outside the repository it tracks (`.temp/tally/` now, its own repository later); the records live inside the tracked repository, under `docs/records/`, as JSON files git keeps.

## 1. Why: what exists today, and where the copies are

Tracking today is spread over five places, each with its own format, and each fact is copied into most of them.

| Where | What | Form | Writer |
| --- | --- | --- | --- |
| `.temp/tracks/board.json` | the progress ledger: milestones, tasks, the commit that landed each, waits | JSON, one file, `flock` | `ledger.py plan/land/wait/other/check` |
| `.temp/tracks/status*.py` | the status: progress bars, tracks, commit graph, open questions | Python → terminal, markdown, or `status.html` + `status-data.js` rewritten every second | the operator, by hand |
| a resume folder's `land.py` | the landing: rebase, `cargo test --locked`, commit with the operator's identity, `--ff-only`, under `landing.lock` | Python | each track |
| `.temp/tracks/track-rules.md` and the resume folder's notes | the operator's standing instructions and hand-off notes | Markdown, 17k + 15k | the operator, orchestrators |
| `.temp/worktrees/<t>/.temp/<t>/` | per-milestone task lists, verification notes, reviews, fixes, follow-ups, open items; per-task `red/green/clippy/fmt/land` run records (`*.json`: command, cwd, started, seconds, exit; `*.log`) | 4,733 files, 81 MB, three conventions | each track's steps |
| `docs/` (git) | decisions (3 files), questions (3), build logs (3), `code-checks.md`, plans with status lines, `README.md`s with status columns, `reports/<date>/` | 47 Markdown files, 5 MB, of which 3.7 MB is one evidence bundle of 195 copied logs | each track's docs commit, by §4 of parallel-build |

**The same fact has up to nine homes.** A milestone part's "built" is written in CLAUDE.md, `docs/README.md`, the build order's status line, the architecture plan's status line, the plan's own status line, the decisions file's status column, the build log, the hand-off note and the ledger. A test count appears in the run record, the verification note, the review, the fixes note, the commit body, the build log, `code-checks.md` and CLAUDE.md. Evidence is kept raw under `.temp/`, then copied whole into `docs/.../reports/` at the close. Every copy is a read for the next agent and a place to drift.

**What already works, and is kept:** the ledger's shape (milestone → task → commit, `also`, `waits`), the run record's shape (`command, cwd, started, seconds, exit`, which every track already writes), the review's shape (`verdict, findings[{severity, file, line, summary, fix}]`), the landing protocol, the locks (`landing`, `checks`, `evidence`, `board.json`), the status page's layout, and the rule that progress is counted from one ledger only.

## 2. Principles

1. **One home per fact.** A fact is a record, stored once, in `docs/records/`. Every other appearance is a *view*, computed when asked: the status page, CLAUDE.md's standing block, a plan's status, a build log rendered as Markdown, a report's index.
2. **Records are JSON; prose is Markdown** (until Phase 7: §16 makes context JSON records too, and no Markdown file is read as context)**.** Decisions, questions, the ledger, checks, build-log entries, reviews, run records, hand-offs and report manifests are records. RULES.md, CLAUDE.md, the READMEs, the plans, the references, the manuals and a report's narrative stay Markdown, served and searched by the harness, never parsed into it.
3. **Hierarchy, not copies.** project → stage → milestone → track → task → attempt. A session asks for the context of its level; the pack is assembled from the homes at that moment, never stored.
4. **Scoped by worktree.** A session binds to one worktree and one track. It writes only its track's tasks and evidence; it reads everything.
5. **Git is the history.** The server is the live view and the only writer of `docs/records/`; it commits the records it changes. No database.
6. **Logs stay where they fall; records point at them.** A run's log is kept in the track's `.temp/` with its SHA-256 in the record. A close bundles the logs a report cites, once, by record id, into `docs/<group>/reports/<date>/`.
7. **The harness is repository-agnostic.** Everything about the tracked repository (tracks, worktree root, groups, the test command, the fingerprint paths, the lock names) is in `docs/records/config.json`. A second repository gets its own.
8. **Never:** push, deploy, read a `.env`, touch an archive, delete a `.temp/` folder, rewrite `main`. The harness inherits the tracked repository's rules 1 to 4 and 8 and adds none of its own powers.

## 3. The shape

```
                 browser (live board, docs, evidence)          agent sessions (Claude Code, Kiro)
                            │  HTTP + SSE                              │  MCP (streamable HTTP; stdio shim)
                            └──────────────────┬───────────────────────┘
                                               │
                                     tally serve  (one process per tracked repository, loopback; one container for every listed repository from §14)
                                     ┌─────────┴──────────┐
                                     │ store   records     │  reads/writes docs/records/*.json, atomic, one writer
                                     │ git     watcher     │  refs, worktrees, dirty files, graph; polled every 2 s
                                     │ scope   sessions    │  worktree ⇄ track binding, claims, live state (.temp)
                                     │ land    protocol    │  rebase → test → commit → ff → record → records commit
                                     │ locks   named       │  landing, checks, evidence, …; held by a session
                                     │ views   renderers   │  status, CLAUDE block, build log md, report index
                                     └────────────────────┘
                                               │
                        <repo>/docs/records/*.json (git)      <repo>/.temp/tally/state/  (runtime, not git; the service's data folder from §14.4)
                        <repo>/.temp/worktrees/<track>/.temp/<track>/… (logs, as today)
```

**Packages** (one npm workspace, TypeScript strict, Node 24, Vitest):

| package | holds |
| --- | --- |
| `core` | the Zod schemas of every record (one source for files, API and MCP inputs), the store (read, validate, write atomically, commit), the git reader, the scope rules, the landing and lock protocols, the view renderers |
| `server` | Hono: HTTP API, SSE `/events`, the MCP server over streamable HTTP (`@modelcontextprotocol/server`, version 2 of the SDK, from 0.9.2; `@modelcontextprotocol/sdk` before), static serving of `web` |
| `cli` | `tally`: every verb of the MCP surface for scripts and humans, `tally status` (the terminal tables `status.py` prints today), `tally serve`, `tally init`, `tally import` |
| `web` | Vite + React + TanStack Query: the pages of §7 |
| `shim` | `tally-mcp-stdio`: a stdio MCP client-to-HTTP bridge for agents that cannot speak HTTP MCP |

## 4. The records (`docs/records/`)

Every file carries `"schema": 1`. A reader refuses another major version; a field is added in one release and removed only after the readers tolerate its absence (the tracked repository's rule 9, applied to the harness).

| file | record | replaces |
| --- | --- | --- |
| `config.json` | the repository's shape: `tracks[{name, worktree, branch}]`, `worktreeRoot`, `groups[]`, `stages[{id, name, weight}]`, `commands{test, sweep[]}`, `fingerprint{paths, exclude}`, `locks[]`, `identity{name, email}`, `recordsCommitPrefix` | the constants in `ledger.py`, `status.py`, `land.py`, `track-rules.md` |
| `ledger.json` | `milestones[{id, stage, group, name, track, weight, built?, tasks[{id, track, status: planned|claimed|landed, commit?, also[], waits?, claimedBy?, since}]}]`, `other[{commit, note}]`, `baseline` | `board.json` |
| `decisions.json` | `[{id, group, text, since, by: operator|build, status: {kind: decided|partly|inForce|open, refs[], note}, replaced?: {date, by, why, was}}]` | the three `decisions.md` |
| `questions.json` | `[{row, group, question, meanwhile, asked, answered?: {date, decision}}]`, `nextRow` | the three `questions.md`, every "the next row is N" sentence |
| `buildlog.json` | `[{group, milestone, date, commits[], built, verified[{what, command, numbers}], decided[], corrected[], open[]}]` | the three `build-log.md` (imported as `{markdown}` blobs first, structured from the next entry on) |
| `checks.json` | `{fingerprint, fingerprintFull, verifiedBy, recorded, checks[{name, result, command, log?}], suites[{name, count, coverage}], modules[{name, files[], tests[], entryPoints[], gaps[]}]}` | `code-checks.md` |
| `reviews/<milestone>-<track>.json` | `{verdict, at, head, findings[…]}`, plus `fixes[{finding, commit}]`, `followup`, `open[]` | `<M>-review.json/md`, `-fixes.md`, `-followup.md`, `-open.md` |
| `evidence/<milestone>.json` | run records: `[{id, task, track, kind: red|green|clippy|fmt|sweep|coverage|land|evidence, command, cwd, started, seconds, exit, log: {path, sha256, bytes}, summary?: {passed, failed, ignored, …}, note?}]` | every `*.json` + `*.log` pair under `.temp/<track>/` (the logs stay) |
| `handoffs/<track>.json` | `{current: {task, from, at, lines[]}, history[]}`, at most about 60 lines each | the resume notes, `checkpoint.md`, `proof.md` |
| `plans.json` | `[{path, group, milestones[], status: next|completed, movedAt?}]` | every plan's status line and `docs/README.md`'s status column |
| `reports/<date>/<name>.json` | a report's manifest: the records it cites by id, the logs it bundled with their hashes, the narrative's path | `reports/<date>/<name>/README.md` indexes and the copied logs |

(Built in Phase 4, 2026-11-04, with these shapes: `decisions.json` keeps each imported row's `status` text with a derived `state`, and `by` and `on` on a row entered or changed through tally; `questions.json` keeps `open`, `answered` and `nextRow`; `buildlog.json` holds `{group, milestone, title, date, markdown}` sections with each group's preamble, so a group renders back byte for byte, and `commits[]` is optional; `checks.json` keeps the fingerprint rows and the command, the checks, the suites, and each module's file table with its prose as `body`, from which `tests`, `entryPoints` and `gaps` are indexed; an evidence record carries `agent` and a stable id, and `tally import evidence` indexes a track's existing `*.json` + `*.log` pairs with the kind read from the file name; `plans.json` rows are `{path, group, status, title, statusLine}`; a report manifest is `{date, name, group, narrative, fingerprint?, cites{evidence, decisions, questions}, bundled[{path, sha256, bytes}]}`. Reviews stay in the tracks' `.temp/` for now. The CLAUDE block sits between `<!-- tally:standing -->` and `<!-- /tally:standing -->` and is a function of the records alone.)

Runtime state that is not history lives outside git in `.temp/tally/state/`: open sessions, who holds which lock, the last git snapshot, the SSE replay buffer. (Under §14.4, each repository's state moves to the service's data folder.)

## 5. Hierarchy and scope

```
project (one config)
└── stage A/B/C (weights)
    └── milestone (group, weight, built?)
        └── task (one track, one commit when landed; waits; claimedBy)
            └── attempt (run records: red, green, clippy, fmt, land …)
tracks ──── worktree ──── sessions (an agent, a model, a start time, a current task)
```

- **Binding.** `session.open({worktree, track, agent})` checks that the path is a git worktree of the repository and that its branch is the track's; it answers a session id. Every later call carries it. A call that writes to another track's task, evidence or hand-off is refused. Reads are unscoped (`scope: mine | all`).
- **Claims.** `task.claim` marks the task `claimed` by the session and shows it live; `task.release` undoes it; a landing clears it. One task claimed per session.
- **Context packs.** `context.pack({level})` assembles, from the homes, exactly what a session at that level reads at its start, and nothing it can find in the commits:
  - **L0 project:** RULES.md, CLAUDE.md (its static part), the config, the open questions.
  - **L1 track:** its worktree and branch, its tasks (planned, claimed, waiting), the shared files it may edit and when (the repository's parallel-build plan §4, as records), its current hand-off.
  - **L2 milestone:** the plan paths and §s the milestone names, its task list, the review checklist (Delivers, Tests, Evidence mapped to tasks), its evidence so far.
  - **L3 task:** the task, the files it touches, the tests written first, its attempts, what it waits on.
  Each pack is a view: assembled on request, never saved, so there is nothing to drift.

## 6. The tools (MCP and CLI, one surface)

Every verb exists twice with the same name and arguments: an MCP tool for agents, a `tally <verb>` command for scripts and humans. (Built in Phase 3, 2026-11-04: the MCP tools are spelled with underscores, `session_open`, `task_claim`, since tool names may not carry dots; claims live in the runtime state, not in `ledger.json`'s `claimedBy`, so a claim never makes a records commit; and the stdio shim is the server itself on stdio, `tally mcp`, sharing the live state through files with `tally serve`.) Inputs are the Zod schemas of `core`; errors name the record and the rule.

| group | verbs | notes |
| --- | --- | --- |
| session | `session.open`, `session.close`, `session.list` | binding (§5) |
| board | `board.get({scope})`, `board.status()` | the status page's data; `tally status` prints the tables |
| task | `task.plan(milestone, track, tasks[])`, `task.claim`, `task.release`, `task.wait(what)`, `task.land(commit, also[])`, `task.other(commit, note)`, `ledger.check()` | `ledger.py`'s verbs, scoped; `land` records only (the landing itself is below) |
| land | `land.run({files[], messageFile, verifiedCode?})` | `land.py`: rebase, test, commit with the configured identity, `--ff-only`, then `task.land`, then the records commit, all under the `landing` lock; refuses what `land.py` refuses |
| evidence | `evidence.record({task, kind, command, cwd, started, seconds, exit, logPath, summary?})`, `evidence.run({task, kind, command})`, `evidence.list({task})`, `evidence.bundle({report, ids[]})` | `run` executes the command in the session's worktree with the configured environment and records it, so a track writes no runner of its own; `bundle` copies the cited logs once into the report's folder with their hashes |
| decision | `decision.list`, `decision.add`, `decision.replace`, `decision.setStatus` | `add` and `replace` are the operator's: the record carries `by: operator` and the CLI asks for `--operator`; a session records, never decides |
| question | `question.list`, `question.add({group, question, meanwhile})`, `question.answer({row, decision})` | `add` takes the next row under the lock, so two tracks never take one number |
| buildlog | `buildlog.append`, `buildlog.render({group})` | `render` gives the Markdown a reader would have read in `build-log.md` |
| checks | `checks.get`, `checks.set({…})`, `checks.fingerprint()` | `set` refuses a fingerprint that is not what `git log` prints for the config's paths at `main`; `fingerprint` answers whether the record stands |
| review | `review.submit`, `review.fixes`, `review.followup` | one review per milestone per track |
| handoff | `handoff.write({lines[]})`, `handoff.read({track})` | at most about 60 lines; the previous one moves to history |
| locks | `lock.acquire(name, note)`, `lock.release(name)`, `lock.list` | `landing`, `checks`, `evidence`, …; a lock dies with its session |
| docs | `docs.read(path)`, `docs.search(query)`, `docs.list` | Markdown and records, read-only; paths are inside `docs/`, RULES.md, CLAUDE.md, README.md |
| context | `context.pack({level, milestone?, task?})` | §5 |
| views | `views.claude()`, `views.readme()`, `views.plan(path)` | the generated blocks (§8) |

**HTTP** mirrors the same verbs under `/api/<group>/<verb>` (JSON in, JSON out), plus `GET /events` (SSE: `ledger`, `evidence`, `git`, `session`, `lock` events, with `Last-Event-ID` replay) and `GET /docs/*` for rendered Markdown.

## 7. The web

One page, routed, served by `tally serve` at `http://127.0.0.1:47560/` (a free port in the operator's 475xx range; the config may change it), live over SSE, the status page's current layout kept where it is good.

| page | shows |
| --- | --- |
| **Board** | the stage bars, every milestone's tasks with who holds each (claimed, by which session, since when), waits as arrows to what they wait on, `ledger.check`'s problems |
| **Tracks** | each worktree: branch, HEAD, ahead/behind `main`, dirty files with +/−, the claimed task, the last evidence record, the locks it holds, the session on it |
| **Graph** | the commit graph of `main` and the tracks, as `status_html.py` draws it |
| **Evidence** | per milestone and task: the attempts in order, red before green, command, exit, seconds, summary; the log opened in place from its path |
| **Reviews** | verdicts, findings, fixes, follow-ups, what is open |
| **Decisions / Questions** | the records as tables, filtered by group; a question's meanwhile beside it; the next row |
| **Checks** | the code-check record: whether its fingerprint stands against `main` now, suites, coverage, modules and gaps |
| **Docs** | RULES.md, CLAUDE.md, the READMEs, the plans, the references, the manuals, rendered with working links; the build logs rendered from records; search |
| **Guide** | how to use the harness (§10), rendered from its own repository |

## 8. The views that replace copies

| today | becomes |
| --- | --- |
| CLAUDE.md "Where the project stands", "Open questions" | a block between `<!-- tally:standing -->` markers, written by `views.claude()` at each landing and close; the rest of CLAUDE.md stays the operator's prose |
| `docs/README.md`'s status column, each plan's status line, the build order's and the architecture plan's status paragraphs | `plans.json` and the ledger; the Markdown keeps a one-line pointer to the Docs page and the record |
| `code-checks.md` | `checks.json`, rendered on the Checks page and by `tally checks render` for anyone who wants the Markdown |
| the build logs' sections | `buildlog.json` entries, rendered on demand |
| the decisions' status column | `decision.setStatus` at the commit that builds it; rendered |
| the evidence bundle copied into `reports/` | `reports/<date>/<name>.json` citing record ids; `evidence.bundle` copies only the logs the report cites |
| `track-rules.md` and the standing orders | the harness's rules (§9) and the config; what is the tracked repository's stays in its RULES.md and its parallel-build plan |

## 9. The harness's rules (its RULES.md, in brief)

1. `docs/records/` is written by the harness alone. A hand edit is a bug; `tally doctor` finds and reports it.
2. Progress is counted from `ledger.json` and nothing else. A commit on `main` is recorded within the landing that put it there, or by `task.other`; `ledger.check` is run at every landing and must report nothing missing.
3. A session writes only its track's tasks, evidence, review and hand-off. Decisions are the operator's; questions take the next row under the lock.
4. A run record is written once, with its log's hash. A log is never edited, moved or deleted by the harness. A report cites records by id; `bundle` copies, never moves.
5. Every generated block is marked and never edited by hand; the harness overwrites it whole.
6. Records commits are docs-only, prefixed `records:`, made by the harness with the configured identity, after each verb that changes a record and at each landing. `ledger check` and the status pass over them by their prefix, so the ledger never has to record its own commits (built in Phase 1, 2026-11-03, in place of "recorded in `other[]`", which would have needed a commit to record each commit).
7. Schemas change additively. A reader refuses a schema it does not know and names it.
8. The harness never pushes, deploys, reads a `.env`, runs `sudo`, touches an archive, removes a worktree or deletes anything under `.temp/`. The landing refuses an operator checkout off main or holding an uncommitted change in a file the landing changes (until 0.3.0: any change outside `docs/records/`; §19.1), a track not on its branch, unrelated staged files, and `main` moving inside the lock, as `land.py` does today.
9. Loopback only. The one trust is the worktree binding; the machine is the operator's.
10. Small files (under 400 lines), tests first, no comments in source: the tracked repository's rules 11, 12 and 14 apply to the harness too, since the same agents build it.

## 10. The guide (what it will cover)

1. Start: `tally init` in a repository (writes `docs/records/config.json` and an empty ledger), `tally serve`, the board in the browser.
2. Connect an agent: the MCP entry for Claude Code (`.mcp.json`, streamable HTTP) and for Kiro (`~/.kiro/settings/mcp.json`), the stdio shim when needed, and what `session.open` needs from a worktree.
3. A session's first minute: `context.pack` at its level instead of reading ten documents; what each level carries.
4. A task's life: `task.claim` → tests first, `evidence.run red` → code → `evidence.run green`, `clippy`, `fmt` → `land.run` → the landing records and commits → `handoff.write` → `task.release` is implicit.
5. Parallel tracks: one server, three worktrees; who may write what; waits and how the board shows them; the locks; what happens when `main` moves inside a landing.
6. A milestone's close: `review.submit`, fixes, `checks.set` at the fingerprint, `buildlog.append`, `evidence.bundle` for the report, `views.claude()`, `plans` moved.
7. Operator operations: decisions and answers, `tally status` from a phone, reading the board.
8. Another repository: what the config needs, what it does not assume.

## 11. Migration from today, without stopping the tracks

The tracks are mid-task. The cut-over is one quiet moment between landings, and every step before it changes nothing they call.

1. **Phase 1, parity (core + cli).** `tally` reads and writes `ledger.json` with `board.json`'s meaning; `tally status` prints `status.py`'s tables; `tally land` does what `land.py` does; `tally import board` converts `board.json`. Tests: a golden import of today's `board.json`; the old scripts' five close-last checks; `land`'s refusals one by one. Nothing in the tracks changes.
2. **Cut-over A (one minute, under the landing lock).** Import `board.json` → `docs/records/ledger.json`; make `ledger.py` and `land.py` one-line wrappers that exec `tally` with the same arguments and print the same lines, so the tracks' instructions stay true. Commit the records on `main` once (`records: import the progress ledger`).
3. **Phase 2, the server and the board.** `tally serve`, SSE, the Board, Tracks, Graph and Evidence pages. `status.py --html --watch` is retired when the board shows the same.
4. **Phase 3, MCP, scope, context.** Sessions, claims, locks, `context.pack`, `docs.*`, the stdio shim, the MCP entries for Claude Code and Kiro. The guide and the harness's rules are written here, and the tracks' next prompts point at them.
5. **Phase 4, the records.** `tally import decisions|questions|checks|buildlog` from the Markdown tables (verified by rendering back and diffing to the original); `plans.json`; the generated CLAUDE.md block; the existing run records indexed from `.temp/` (they share one shape already); the 195-file bundle re-expressed as one manifest citing records (the copied logs stay where they are, per the operator's instruction that nothing under `.temp/` or a report is deleted). RULES.md and parallel-build are amended by the operator for what §12 lists.
6. **Phases 5 to 7 (§14 to §17):** the service for many repositories, working in parallel, and context as records. They replace the earlier Phase 5 (its own repository, `tally init` for a second repository, a release), which the operator closed on 2026-11-04. The remote already exists. There is no release.

Each phase ends with its tests green and a short entry in the harness's own ledger (it tracks itself).

## 12. What only the operator can decide

These change what a record means, where it is stored for good, or a rule of the tracked repository, so they are the operator's (rule 10). The harness is built to the answers.

| # | decision | recommended |
| --- | --- | --- |
| 1 | **Where the records live.** (a) `docs/records/` on `main`, committed by the harness at each landing; (b) a separate branch or an existing records-archive repository; (c) in `.temp/` with snapshots into `docs/` at each close. | **(a)**: tracked by git in the docs folder as asked; no rebase conflict, since tracks never edit the files; the cost is one `records:` docs-only commit per landing on `main` |
| 2 | **Records commits on `main`.** Rule 16 says one commit per task; a `records:` commit is no task's. | allow them as the ledger's own, recorded in `other[]`, docs-only, the operator's identity; amend rule 16 and "The progress ledger" |
| 3 | **Which Markdown becomes records.** Decisions, questions, build logs, `code-checks.md`, status lines, report indexes: yes. Plans, references, manuals, RULES.md, CLAUDE.md, READMEs: stay prose. | as listed; build logs imported as blobs first |
| 4 | **Generated blocks in CLAUDE.md and `docs/README.md`.** | yes, between markers, written by the harness only |
| 5 | **The landing moves into the harness** (`land.run`), with `land.py` as a wrapper. | yes; one protocol, one lock, the record written in the same transaction |
| 6 | **Logs stay in `.temp/`; reports cite records and bundle only what they cite.** Today's copied bundle is kept as it is. | yes, per the operator's instruction to keep every `.temp/` record |
| 7 | **The name and the port.** `tally`, `127.0.0.1:47560`. | the operator's |
| 8 | **Decisions and answers are entered only with `--operator`** (CLI or the web), never by a session's MCP call. | yes |

## 13. Not in scope

A chat between agents (§15.6's notes are records with an owner and a state, not a chat); an order path or anything that reaches a broker, the archive or the VPS; a database; authentication beyond the worktree binding; replacing git as the history; editing the plans' prose from the web.

## 14. One service for many repositories (Phase 5, approved 2026-11-12)

**Status: approved 2026-11-12, with every recommendation of §18 as written. Nothing is built.** The first §14 was approved the same morning. The operator then asked for more, and §14 to §18 are written to that:

- Tally runs as a Docker service on the operator's machine, always on.
- Repositories are added and removed in a sidebar in the browser, with no terminal and nothing written by hand for a repository.
- The improvements the tracks asked for on 2026-11-04 are built, so that agents work in parallel from many worktrees with less friction (§15).
- A repository's context is JSON records on its main branch, served through the MCP tools. No Markdown file is context (§16).
- The user of tally is an agent, not a person. The MCP surface is designed for what a session needs, and the browser is kept to what only the operator can do.

What the morning's approval settled still stands unless §18 lists it: records and config stay in each repository, a session is found from its worktree, state is kept outside the repository, configs reload, and there is an overview with a board for each repository.

### 14.1 What changes, and what stays

**What stays:**
- Each repository's `docs/records/` on its main branch, with the schemas of §4. New fields are optional (rule 8).
- `session_open({worktree, agent})`, the worktree binding and the scope rules.
- The landing's promise: main only moves by fast-forward to commits whose checks passed, in a clean checkout, each commit checked alone with the checks its own files choose, unless the landing was asked to check its tip only, which its record says (section 25).

**What changes:**
- One container serves every repository. It is the only writer of records and state.
- Agents reach it at one MCP URL. The CLI becomes a client of the same server (§14.9).
- The container has no compiler and no test runner, so it never runs a repository's commands. The agent runs them through a script tally writes, and tally checks the result (§14.8).

**Repositories are isolated.** A session reads and writes only its own repository's records, context and logs. Nothing is shared between repositories: what agents working in parallel share, they share inside one repository. The overview and `repo_list` show every repository's name and progress, and nothing more.

### 14.2 The service

`Dockerfile` and `compose.yaml` at this repository's root build one image: Node 24, git, and the built packages. Nothing of any tracked repository's toolchain is in it.

```yaml
services:
  tally:
    build: .
    restart: unless-stopped
    user: "${TALLY_UID}:${TALLY_GID}"
    ports: ["127.0.0.1:47560:47560"]
    environment: { TALLY_HOME: /data, HOME: /data, TALLY_WORKSPACE: "${TALLY_WORKSPACE}", GIT_CONFIG_GLOBAL: /etc/tally/gitconfig }
    volumes:
      - "${TALLY_WORKSPACE}:${TALLY_WORKSPACE}"
      - "${TALLY_GITCONFIG}:/etc/tally/gitconfig:ro"
      - tally-data:/data
```

- **The workspace** is one folder of the host that holds every repository tally may track. It's mounted at the same path inside the container. The path must be the same on both sides: git stores a worktree's location as an absolute path, a run record stores its log's path, and an agent sends its worktree's path.
- **The user** is the operator's uid and gid, so every file and commit tally writes belongs to the operator.
- **The port** is published on the host's loopback only (rule 11). Inside the container the server listens on every interface, since only the published port reaches it.
- **The data volume** holds the list of repositories and all runtime state (§14.4). The image makes `/data` writable by any user, so a new volume works under the operator's uid.
- **Restarts.** Everything live is on disk, the landing queue included, so a restart loses only the calls in flight. Starting, stopping and rebuilding the container are the operator's. No agent does them.
- **Git as the operator has it.** The image carries a recent git and git-lfs. The operator's global git config and global ignore file are mounted read-only, so the container's git ignores and filters what the host's git does. When a repository is added, tally checks that the container's git can open it and that every filter its attributes name exists in the container. If one is missing, the repository isn't added, and the answer names it.
- **Tally's own commits** (records, and a landing's commit) are made inside the container with the config's identity. Tally turns hooks and signing off for each of these commits, since the hooks' tools and the operator's keys aren't in the container (§18).

### 14.3 The list, the sidebar and the operator's actions

`/data/repos.json` holds `{schema: 1, repos: [{name, root, addedAt}]}`. A `name` is the short handle in URLs, tool arguments and the state folder: lowercase letters, digits, `-` and `_`, unique. `root` is the repository's own checkout, never a linked worktree, and is inside the workspace.

The browser has a sidebar on every page that collapses to a narrow strip. It lists each repository with its progress, its open sessions and its count of problems.

- **Add.** A folder browser shows the folders of the workspace and marks the git repositories. Choosing one adds it under a name that defaults to the folder's name.
  - A repository that already has `docs/records/config.json` is added as it is.
  - Otherwise tally starts it: a default config, an empty ledger whose baseline is main's tip, and a `context/` folder, committed as `records: start tracking`.
    - The identity is the repository's own `user.name` and `user.email`, or the service's default (`TALLY_GIT_NAME`, `TALLY_GIT_EMAIL`).
    - `commands.test` is the command tally can read from the repository's files (a `package.json`, a `Cargo.toml`, a `pyproject.toml`). When it finds none, the command is one that fails and says no check is set yet.
    - There is one stage, and the fingerprint covers the whole repository.
    - The first session fills in the real checks and the context (§16.7), not the operator.
  - Tally adds `.temp/` to the repository's `.git/info/exclude` when the repository doesn't ignore it already. No tracked file changes.
- **The default repository** is the first one added, until the operator picks another in the sidebar. A call that names no repository goes to it (§14.5). `repos.json` keeps its name as `default`.
- **Remove** takes a repository off the list. It's refused while sessions are open in it, and it leaves the records, the worktrees and the state alone.
- **Questions and decisions.** An open question shows in the sidebar and on its board with a box for the answer. A decision is entered the same way. The CLI's `--operator` keeps working and makes the same call.
- **Closing a session.** A board lists its open sessions, and the operator can close one that was left behind.

These are the operator's actions. They exist as HTTP calls for the browser (`/api/repos`, `/api/fs`, `/api/r/<name>/operator/…`) and no MCP tool does them. Agents get `repo_list`, which only reads.

Every route checks the request's `Host` and `Origin`. The operator's actions also need a JSON body and a header that a web page can't send to another site. So a page open in the operator's browser can't add a repository or answer a question, though it can reach the loopback port.

### 14.4 Runtime state

Each repository's state is in `/data/state/<name>/`: `sessions.json`, `claims.json`, `locks.json`, `queue.json`, each session's inbox, and `locks/landing.lock`. `Repo` gains `name` and `stateDir`, and `statePath(repo, …)` joins under `stateDir`, so its callers don't change. Tests set `TALLY_HOME` to a temp folder.

The server is the only process that writes state. The landing lock stays as a guard against a second server on the same data folder. A build from before this phase, run on the host, takes a different lock file. That's why the cut-over stops it first (§17.2).

### 14.5 Finding the repository

- **The registration** is one URL, `http://127.0.0.1:47560/mcp`, added once to each agent tool at user scope. `tally mcp` on stdio stays as a bridge to that URL for an agent that can't speak HTTP.
- **`session_open({worktree, agent})`.** `git rev-parse --path-format=absolute --git-common-dir` in the worktree names the shared `.git`, and its parent is the repository's root. Tally looks that root up in the list, then finds the track whose worktree it is. The repository's own checkout on its main branch gives operator scope. `track` is still accepted and, when given, must agree.
- **Tools that carry a session** use that session's repository. A session id is looked up in each listed repository's sessions file.
- **Read tools with no session** take `sessionId` or `repo`. With neither, the call goes to the default repository (§14.3). So adding a second repository breaks none of the first one's callers.
- **The server's instructions** tell a new session all it needs to begin: call `session_open` with the folder it works in. No file in the repository has to point an agent at tally.

### 14.6 Reloading

One `Repos` object holds the list and an open `Repo` for each entry. Every call and every watcher tick asks it for a repository. It re-reads `repos.json` or a `config.json` when the file's time or size has changed. A config that no longer parses doesn't take effect: the last good one stays, and the error shows on that repository's board and in its tools' answers. This closes open item 5.

### 14.7 The server's paths

| path | serves |
| --- | --- |
| `/` | the overview: every repository's progress, sessions, queue and problems |
| `/r/<name>/` | that repository's board |
| `/api/r/<name>/…` | its API and its `events` |
| `/api/repos`, `/api/fs` | the sidebar: the list, and the workspace's folders |
| `/mcp` | the one MCP endpoint |
| `/api/…`, `/events` with no name | the default repository, until the release after a second repository is listed removes these paths |

There is one watcher for each listed repository, started and stopped as the list changes. The web build's fetches are relative to its board's base, so one build serves every board.

### 14.8 Commands run where the toolchain is

The agent's own shell has the compiler, the test runner and the database. The container has none of them. So tally writes scripts, and the agent runs them.

- **The runner.** At `session_open` and at `track_open`, tally writes `<worktree>/.temp/tally/run`, a POSIX `sh` script. It's generated, overwritten whole, and never in git.
  - The agent calls `.temp/tally/run <kind> [--task M:T] -- <command…>` in its own shell.
  - The script runs the command with the config's environment (`commands.env`, `unset`, `tmpdir`) and shows the output live. It keeps the output in a log under the repository's own `.temp/tally/logs/<track>/`, outside the worktree, so closing a track loses no log.
  - It takes the command's own exit status before the output is piped to the log, so the pipe can't hide a failure.
  - When the command ends, the script writes a result under `.temp/tally/results/`: the kind, the task, the commit, the times, the exit status, the log's path, and the command's arguments separated by NUL bytes. These are plain fields. The server builds the JSON record from them, so nothing depends on quoting done in `sh`. The result is written whole and then renamed, so the server never reads half of one.
  - A run that outlasts the agent tool's limit on one command is started in the background. The script writes its result whether or not anything reads its output.
- **Taking the result in.** The repository's watcher sees the new file within its 2 s tick. The server hashes the log, reads the totals and the failing tests out of it, and writes the run record. The agent made no MCP call and met no lock. The record reaches the agent's inbox (§15.6).
- **A landing's checks** run the same way, from a script written for that turn (§15.3).
- **What tally can vouch for.** Tally no longer sees the tests run. It checks that the result is for the commits being landed, that the command is the configured one, that the run began after the turn did, and that the log is there to be hashed. A session that wrote a false result by hand would not be caught. That's the trust rule 11 already gives: the worktree binding, on the operator's own machine.

### 14.9 The CLI as a client

Every `tally` verb becomes one HTTP call to the server at `TALLY_URL` (by default `http://127.0.0.1:47560`). The server does the work, so there's one writer and no lock for a script to lose.

- `--repo`, `TALLY_REPO` and the upward search still name the repository, which must be listed.
- The verbs and their output don't change. The ones the first tracked repository uses are held to today's output by tests.
- `tally land` joins the queue, waits its turn, runs the turn's script on the host and reports as today.
- A verb that takes a file (`land --message`, `checks set --file`, `buildlog append --file`, the importers) reads it on the host and sends its contents, since the container doesn't see the host's folders outside the workspace. A verb that takes a folder of logs to hash in place (`import evidence`, `report manifest --bundle`) needs that folder to be inside the workspace.
- If the server isn't reachable, the command says so and exits 1. Nothing is written.

(Built 2026-11-12 with one difference: a command is carried out by the service only when `TALLY_URL` is set. With it unset, `tally` works on the files itself, as before, so a repository that isn't served needs no service. The service runs the same command code and sends back its lines and exit status. `tally land` joins the queue, runs each turn's script on the host and waits. A file named with `--message`, `--file`, `--config` or `--narrative` from outside the repository is copied into the repository's `.temp/tally/spool/`, where the service can read it.)

## 15. Working in parallel (Phase 6)

Five tracks reviewed tally on 2026-11-04 after a day of parallel work. This section is built from what they asked for. §15.8 maps each of the 15 open items to its answer.

### 15.1 A session's first call

`session_open` answers with the session, its **brief** and its **inbox**. The brief is the context pack for the session's scope (§16.4): the project in short, the rules, the track's tasks, its hand-off, who else is working and on what, and what overlaps. One call, and the session can start.

**A session that goes quiet.** Every call marks its session as seen, and so does every run taken in from its worktree. A session not seen for four hours (the config's `sessions.idleMinutes`) is closed by the server the way `session_close` closes it: its claims and locks are released. Its next call is told to open again. Until now nothing ended a session whose agent had died.

### 15.2 Tracks that agents open

A track stops being a line an operator adds to the config. `docs/records/tracks.json` holds the tracks agents opened: `{name, branch, worktree, parent?, purpose, paths?, openedBy, openedAt, closedAt?, closedBy?, closedWhy?}`. Tracks in `config.json` are still read, so the first tracked repository's tracks work unchanged. A name is in one of the two places only.

- **`track_open({name, purpose, parent?, paths?})`** creates the branch at main's tip and the worktree at `<worktreeRoot>/<name>`, writes the runner into it, and answers its path. `worktreeRoot` is a new optional field of the config, `.temp/worktrees` by default. An operator-scope session may open any track. A track's session may open a child of its own track.
- **A child track** is how one track runs helpers in parallel. The helper gets its own worktree, branch and session, and the board shows it under its parent. The parent's session may write its children's tasks, evidence and hand-offs. Every track, child or not, lands on main through the same queue.
- **`track_close({name})`** removes a track's worktree and branch. Tally removes only worktrees it created (§18).
  - It's refused while the track has a session, a claim, uncommitted work, or commits that aren't on main.
  - It's also refused while a child of the track is open.
  - `git worktree remove` deletes ignored files without asking, and that is what is wanted of build output (`node_modules`, `dist`, caches, logs, a copied `.env`): they are deleted with the worktree and named in the answer (`cleaned`). What an agent kept under the worktree's `.temp/` (its scratch, apart from tally's runner folder and the landing checkout) is moved to `<repo>/.temp/closed/<track>/` first (`kept`); a second track of the same name gets the close time in its folder's name. A changed tracked file, a file git neither tracks nor ignores, and a commit not on main still refuse.
  - Tally removes its own landing checkout, then keeps the scratch, then removes the worktree with `git worktree remove`, then the branch with `git branch -d`. Run logs aren't in the worktree (§14.8), so none is lost.
  - **The service closes a landed track that sits idle** (`closeIdleTracks`, on its tick after the sessions expire): tally opened it, its ledger has at least one task of the track and all are landed, its branch is not ahead of main and its worktree is clean, no session, claim, queued landing or open child, and it has rested for `worktrees.idleMinutes` (60 by default) since the later of its last landing and its last session ending. `tracks.json` records `closedBy` (agent `tally`) and `closedWhy`. The parent track, or main, is told once; a landed and idle track whose worktree holds uncommitted files is reported once, naming them. `worktrees.keep: true` turns it off. A session that opens in a closed track's folder is told so.
- **One task per session** stays. A helper is a child track with a session of its own.

### 15.3 The landing queue

Each repository has one queue, first come first served, kept in `queue.json`.

1. **`land_start({sessionId, message?, files?, task?, deferred?})`** makes today's checks of the arguments and the worktree, and answers a ticket: its position and, for each ticket ahead, the track, the agent, the state and since when. It never blocks.
2. **`land_wait({ticket, seconds})`** holds the call open for up to 30 seconds and answers as soon as the ticket's state changes. An agent can't sleep, so this is how it waits.
3. **The turn.** When a ticket reaches the head, tally takes the landing lock for a moment and prepares it:
   - It checks the worktree again, since the agent may have staged or committed since `land_start`.
   - It commits the named files, and only those, on the track's branch, and remembers that tip.
   - It moves the track's landing checkout to that tip and rebases there, onto main. The agent's own working tree isn't touched, and the stash is never used.
   - It writes the turn's script, `.temp/tally/land.sh`, with the commits and the checks in it (§15.4).
4. **The checks.** The agent runs the script. It moves the landing checkout to each commit ahead of main, oldest first, runs that commit's checks, and writes one result. While it runs, the queue shows the ticket as "testing", and so does the board.
5. **The finish.** When the result shows every commit passed, tally takes the lock again. If main moved in the meantime, the turn is prepared again and its checks run again. Otherwise tally does the rest as one step:
   - It fast-forwards main.
   - It records the task as landed with the final hashes, along with any deferred parts (§15.5).
   - It commits every record waiting on disk as one `records:` commit.
   - It brings the track's branch up to main with `git reset --keep`, when the branch still ends at the tip tally remembered. Uncommitted work is kept, though a file staged since then comes back unstaged. If the agent committed more in the meantime, or main changed a file the agent has open changes in, tally leaves the worktree alone, and the answer says the landing is done and the worktree needs `git rebase`.
6. **A failure** changes nothing on main. The landing's own commit is undone as today, its files left staged. If the agent has committed on top of it, the commit stays on the branch, and the answer says so. The answer names the commit, the check, the log and the failing tests.
7. **A turn that stalls.** While it runs, the script touches a heartbeat file from a loop that ends when the script does. A turn loses its place when its script hasn't started within two minutes, when its heartbeat is a minute old with no result, or when it passes the turn's hard limit (an hour, unless the config says otherwise). Its commit is undone and the next ticket begins. A session that died never blocks the queue.

Records are written at any time and never wait on a landing. Their commit is made at the finish of each landing and when the last session closes, and never while a turn is in progress. So a records commit can't make a turn's checks stale, and main's log shows one `records:` commit for each landing at most. `tally records commit` waits for the turn to end.

Not built: letting one landing pass another when their files can't overlap. Checks chosen by path keep a small landing's own turn short, and the queue is fair.

### 15.4 Checks and evidence

- **Checks by path.** `commands.checks` is a list of `{name, command, paths[]}`. A landing runs every check whose paths match a file its commits change. The list is a new optional field. `commands.test` stays required, and with no list a landing runs it, or the track's own `test`, as today. An end-to-end check listed for the pages' paths then runs at every landing that touches them.
- **Evidence** comes from the runner (§14.8). It needs no MCP tool and no CLI. `--task` is optional: without it, the record is filed under the session's claimed task, or under the commit when the work has no task.
- **A red must fail.** A run of kind `red` whose command exited 0, or whose log shows no failed test, is kept with a `problem` and doesn't count as the task's red.
- **`evidence_run` and `land_run` go.** The server can't run commands. `evidence_record` stays, and `land_start` with `land_wait` replaces `land_run` (§17.2).

### 15.5 A ledger that shows its gaps

All of these are new optional fields.

- **A milestone's `delivers`:** `[{id, what, paths?}]`, the things it owes.
- **A task's `brief`, `paths` and `covers`:** what to do, the files it expects to touch, and the deliverables it covers.
- **A task's `waitsOn`:** `[{task?, note?, what}]`. A wait names a task or a note. The free-text `waits` is still read.
- **A landed task's `deferred`:** `[{what, to?}]`, the parts that didn't land and the task that will finish each.

`ledger_check` then reports, beside the commits no record names:
- a deliverable no task covers
- a wait on a task that doesn't exist or that nobody has planned
- a deferred part with no task to finish it

A task with deferred parts shows as "landed in part" until those tasks land. A wait clears itself when the task it names lands, and the waiting session is told. `ledger_check` takes `scope: "mine"`, so a track sees only what is its own to fix.

### 15.6 What agents see of each other

- **Overlaps.** At each tick the watcher works out, for every open track, the files it has changed: its commits ahead of main and its uncommitted work. Two tracks that changed the same file overlap. The brief shows a session's overlaps, and so do `task_claim` and `land_start`. They warn, and refuse nothing.
- **Notes.** `note_post({to, kind, text, about?})` leaves a note for one track, several, or all. The kinds are `heads-up`, `request`, `answer` and `finding`. `about` names paths or a task. `note_reply` and `note_done` follow it up. Notes are records of their own, in `context/notes.json`: `{id, from, to, kind, text, about?, at, replies[], doneAt?}`. Unlike a context entry (§16.3), a note changes: it gathers replies and is marked done.
- **The inbox.** Every tool's answer carries `inbox`: what is new for this session since its last call. Each item is delivered once, and `inbox_get` reads them again.
  - a note addressed to its track or to all
  - the operator's answer to a question it asked
  - a commit on main that changed a file it has changed
  - a wait of its own that cleared
  - its place in the queue, and its turn
  - a run taken in, or kept with a problem
  - a context entry that changed for the paths it works on
- **Leftover stashes** are listed among the board's problems, since every worktree shares one stash list.

### 15.7 Answers that say what happened

- **Outcomes.** A writing tool answers `{done: true, …, records: "waiting" | "<commit>"}`. An error means nothing was written. Writes queue inside the server, so "the lock is held" is never an answer.
- **Filters.** Every list tool takes `ids`, `group`, `track`, `state`, `since`, `limit` and `fields`. The defaults are small: `question_list` answers the open rows, and `board_get` with `scope: "mine"` answers only the session's own track.
- **`docs_list`, `docs_read` and `docs_search` go.** No track used them. `context_get` takes their place (§16.4).

### 15.8 The 15 open items

| # | open item of 2026-11-04 | answered by |
| --- | --- | --- |
| 1 | a real landing queue | §15.3 |
| 2 | sub-streams inside a track | child tracks, §15.2 |
| 3 | the ledger can't show gaps | `delivers`, `covers`, `waitsOn`, §15.5 |
| 4 | no "landed in part" | `deferred`, §15.5 |
| 5 | config is read once | §14.6 |
| 6 | evidence needs a planned task | the runner's optional `--task`, §15.4 |
| 7 | evidence has no CLI command | the runner, §14.8 |
| 8 | a session holds one task | child tracks, §15.2 |
| 9 | leftover stashes | no stash in a landing, §15.3; listed as problems, §15.6 |
| 10 | "not in the ledger" between landing and recording | one finishing step, §15.3; `scope: "mine"`, §15.5 |
| 11 | a wait note outlives the wait | waits that clear themselves, §15.5 |
| 12 | the landing checkout and rule 10 | §18 |
| 13 | `docs_read` and `docs_search` unused | removed, §15.7 |
| 14 | no end-to-end check at landings | checks by path, §15.4 |
| 15 | a track looks ahead of main while it tests | the "testing" state, §15.3 |

### 15.9 Phases, and records committed once per phase (2026-11-14)

- **A phase is a stage.** `docs/records/phases.json` holds `{id, name?, weight?, goal?, decision?, openedAt?, openedBy?, closedAt?, closedBy?, summary?, commit?}`: a phase added by `phase_add` whole (it joins `config.stages` when the repository is opened, as `tracks.json` joins `config.tracks`), and, for a stage the config lists, only its id and closing fields once it is closed. `commit` is the tip of main the phase closed at.
- **`records.commitAt: "phase"`** is one optional config key, read with `commit` and `batch` by one function, `recordsMode`: `never`, `each`, `rest` or `phase`. In `phase` mode none of the three flush points (a write, the last session closing, a landing finishing) commits; `phase_close` and `records_commit` do. A release that does not know `commitAt` reads the config as `rest`, which is safe. A new repository starts in `phase` mode.
- **`phase_close`** checks (tasks landed, nothing unrecorded on main, no landing queued), closes the tracks that are wholly the phase's with the close of §15.2, writes the closing fields, tells every session, and makes one records commit; a landing's turn makes it wait, and the flush after that landing still makes it. A closed phase takes no milestone or task. `phase_list` runs the same checks without writing.


## 16. Context as records (Phase 7)

### 16.1 The principle

**Everything a session needs to know about a repository is a JSON record on its main branch, served through the MCP tools. No Markdown file is context: tally reads none and writes none.** This replaces the second half of principle 2, and §8's generated Markdown blocks.

- A record has fields, so a session asks for what applies to its files, its task, or the time since it last looked.
- Tally is the only writer, so two tracks never conflict over a context file.
- An entry is small, so a brief is small.

A repository follows this section once its config says `context: "records"`, a new optional field. A repository added in the sidebar after Phase 7 starts that way. Until a repository's config says so, its packs carry its RULES.md and CLAUDE.md as they do today (§16.8).

### 16.2 The context folder

`docs/records/context/` on main:

| file | holds |
| --- | --- |
| `project.json` | the project in short: its purpose, its stack, its layout (a path and what is there), its glossary |
| `rule.json` | what must and must not be done, each with its reason |
| `convention.json` | how things are done here |
| `area.json` | the parts of the code: their paths, what each is for, its entry points |
| `interface.json` | what one part promises another |
| `howto.json` | how to build, run, test and debug |
| `finding.json` | what a session learned that the next one would otherwise learn again |
| `notes.json` | what agents told each other; these are notes, not entries (§15.6) |

The rest of a repository's context already has a home in `docs/records/`: the ledger, with each task's `brief` in place of a plan's prose, the decisions, the questions, the hand-offs, the checks and the build log.

### 16.3 An entry

`{id, kind, title, text, paths[], tags[], refs[], by: {track, agent}, at, replaces?, section?, source?, template?, tailor?, retiredAt?}`

- **`id`** is the kind and the next number, given by tally under the lock, the way a question takes its row.
- **`title`** is at most 120 characters and **`text`** at most 2,000. A longer subject is several entries.
- **`paths`** are globs from the repository's root. They are how an entry finds its reader.
- **`refs`** name other records: a decision, a question, a task, another entry.
- **An entry is never edited.** A change is a new entry that `replaces` the old one, so "what changed since" is always answerable.

### 16.4 Reading

- **The brief** (§15.1) is assembled when asked and never stored. It carries:
  - `project.json`
  - every rule
  - the track's tasks with their briefs, and its current hand-off
  - the titles and ids of the entries whose paths match the track's or the claimed task's
  - who is working, on what, and the overlaps
  - the count of open questions
  - the inbox
- **`context_get({ids?, kind?, paths?, tags?, query?, since?, limit?, fields?})`** answers entries. `paths` asks for what applies to these files. `since` asks only for what changed after a time, so a session that resumes reads the difference and not the whole.
- **`task_claim`** answers with the entries that match the task's paths, and its overlaps.
- **`context_pack({level})`** stays as the assembled view at each level. For a repository whose config says `context: "records"`, it's built from records alone.

### 16.5 Writing

- **`context_put({kind, title, text, paths?, tags?, refs?, replaces?})`** and **`context_retire({id, why})`**. Any session may write a convention, an area, an interface, a how-to or a finding, and its track and agent are recorded.
- **Rules and `project.json`** are written only by an operator-scope session. A track that wants a rule asks a question. A rule needs its `section` and its `source` (§16.9).
- **A landing refuses a commit that touches `docs/records/`.** Records change through the tools alone (rule 1).

### 16.6 Logs as records

- **A run** is a record: the command, the exit, the totals and up to 20 failing tests with their first lines. Its raw output stays a file where it fell, named in the record by path and hash (rule 6). It's a program's output, and a session rarely needs more than the record.
- **The build log** takes structured entries: `{group, milestone, date, commits[], built, verified[{what, check, totals}], decided[], corrected[], open[]}`. Sections imported as Markdown stay as they are.
- **The activity log** is `docs/records/log/<date>.json`: one event for each write, `{at, session, track, agent, verb, target, result}`. `activity_get({since, track?})` tells a session what happened while it was away. From 0.4.0 it also holds one `session_open` event when a session opens (no target) and one `session_expire` event when tally closes an idle session (target `idle <n> min`, written before the session ends, so it rides with the records commit that end may make). A session has at most one `session_expire` event: tally looks for it in the days since the session was last seen before writing it. A write that fails does not stop the session from ending; it is shown as the repository's problem, in the sidebar and the overview, for an hour. An ended session is read back from these events and stored nowhere else (§20.4).

### 16.7 A new repository's first session

A repository added in the sidebar has a default config and an empty context. The first operator-scope session's brief says so, and lists what is missing. That session reads the code and fills it in:
- `repo_configure({checks?, commands?, stages?, fingerprint?, locks?, worktreeRoot?})` writes `config.json`. The config is a record like the others: written through a tool, never by hand.
- `context_put` writes the project, its areas, its how-tos and its conventions.

Nothing lands unchecked in the meantime. A landing runs the default `commands.test`, and where tally could read no command from the repository's files, that default fails by design.

### 16.8 Repositories that already have Markdown

- **The importers** (`tally import decisions|questions|checks|buildlog|plans|documents`) stay as the one-time way in.
- **The Markdown verbs** (`views claude`, `buildlog render`, `checks render`, the plans and documents indexes, a report's narrative) keep working for the first tracked repository until its config says `context: "records"`. The operator sets that day. A repository added after Phase 7 never has them.
- **Moving a repository's prose into context** is a session's work in that repository: its rules become rule entries, its plans become milestones' `delivers` and tasks' `brief`s, and what its standing notes said becomes entries. Tally never deletes or rewrites a repository's Markdown. What becomes of those files is that repository's decision.

### 16.9 The rulebook template (2026-11-14)

Rules need a shape, and a repository needs somewhere to start.

- **A rule has a section and a source.** Two optional fields on an entry, required of every rule written from now on: `section` (`authority`, `safety`, `working` or `once`) and `source` (whose word it is and when, or a decision's id). A rule written before has neither, reads as it is and sorts last. Two more fields belong to the template: `template` (the key of the template rule an entry came from, which every successor keeps) and `tailor` (the question the project still has to answer, dropped when the rule is replaced).
- **The template** is 29 short rules in four sections, shipped in tally (`rulebook-template.ts`), with the specifics of any one project taken out. `rulebook_adopt` (operator session, on the operator's word) adds each rule the repository has never had, so a rule that was tailored or retired never comes back and a second call adds nothing. It is a call and not a file written when a repository is added, because a repository that already has rules would otherwise get 29 it did not ask for.
- **Tailoring** is `rule_tailor`: the successor of a rule, with what is left out kept, so a `source` alone settles a rule as written. An operator session's brief lists the rules that still carry a question (`tailoring`).
- **Reading.** `rulebook_get` answers the rules in rulebook order. The brief carries each rule slim (`id`, `section`, `title`, `text`), and the size cut spares `brief.rules` while any other part can be cut, so a large brief never loses the authority and safety rules first.

## 17. Building it, and the cut-over

### 17.1 The order

Each phase is written tests first, in temp repositories under `TALLY_HOME`, and ends with every test green.

1. **Phase 5, the service.**
   - `core/repos/`: the list, finding a repository from a worktree, reloading.
   - State under `stateDir`.
   - The runner, and taking results in.
   - The landing in turns, with its queue.
   - The server's paths, the sidebar and the operator's actions.
   - The CLI as a client.
   - The image and `compose.yaml`.
2. **Phase 6, working in parallel.** `tracks.json` with `track_open` and `track_close`, checks by path, the ledger's new fields and what `ledger_check` reports, overlaps, notes, the inbox, outcomes and filters.
3. **Phase 7, context as records.** The context folder and its tools, the brief, the structured build log, the activity log, `repo_configure` and a new repository's first session.

The landing in turns is in Phase 5, not Phase 6, because a server in a container can't run the tests itself.

### 17.2 The first tracked repository's cut-over

One quiet moment, chosen by the operator, once Phase 5 is green:

1. Stop the board. Wait until no session is open and no landing runs. Run `tally records commit` if records are waiting.
2. Start the container, and add the repository in the sidebar.
3. Change each agent tool's registration to the URL.
4. Change the tracks' standing instructions: `.temp/tally/run` in place of `evidence_run`, and `land_start` with `land_wait` in place of `land_run`. Scripts that call `tally land` or any other CLI verb don't change (§14.9).
5. `tally ledger check` must report nothing missing, and a session opened on a track's worktree must bind as before.

The repository's old state folder is no longer read. It's removed in a session of that repository, never by tally.

**Going back** from Phase 5 is clean: stop the container, restore the registration and run the previous build. No record's shape changed. From Phase 6 on, records carry new optional fields that an older build would drop when it next wrote the file, so going back past Phase 6 means giving those fields up.

### 17.3 The rules that change

RULES.md is amended as each phase is built:

| rule | change |
| --- | --- |
| 1 | the context folder is part of the records, and a landing refuses a commit that touches them |
| 5 | state is in the service's data folder, not under the repository's `.temp/` |
| 6 | a run's log is kept under the repository's `.temp/tally/logs/`, outside the worktree, and the server writes the run record from the runner's result |
| 7 | the records commit is made at the finish of each landing and when the last session closes |
| 9 | the landing refuses a result that is missing, failed, or not for the commits being landed; the agent runs the checks |
| 10 | tally creates a track's branch and worktree, and may remove a worktree it created once nothing in it can be lost; it cleans its own landing checkouts |
| 11 | the service is published on the host's loopback only |

### 17.4 As built (2026-11-12)

Phases 5, 6 and 7 are built, tests first, with 55 MCP tools, and are on `main`. The first tracked repository's cut-over (§17.2) has not been made. Where the build differs from the sections above:

**Kept until the cut-over, as §18's decision 10 says:**
- `evidence_run`, `land_run` and the three `docs_*` tools are still there. A server of one repository, started with `--repo` on the host, needs them.
- A records commit is still made at once for a repository whose config doesn't say `records.batch`. While a landing has its turn it waits, and goes in when that landing finishes (decision 9 is met for landings, not yet for every write).

**Built differently:**
- **The CLI** is a client of the service only when `TALLY_URL` is set (§14.9).
- **Overlaps** are worked out when a tool answers, not at each tick of the watcher.
- **A wait that cleared** reaches the waiting track as a note the landing leaves, so it is also a record.
- **`task_claim`** answers the entries about the task's own `paths`, and not the entries that apply everywhere.
- **The inbox** reads the last 30 seconds again on each call and skips what it has delivered, so an item written late isn't lost.
- **The activity log's events** carry no `result`: an event is written only for a write that succeeded.
- **`startRecords`** sets `context: "records"` and makes no `context/` folder. A missing file reads as empty.
- **`worktreeRoot`** must be a folder inside the repository.
- **A child track** takes its parent's `paths` when it names none, and can't go wider.
- **A landing that changes a file no check covers** is refused when the config has `commands.checks`.
- **`/api/cli`**, the endpoint the `tally` command calls, refuses a repository outside the workspace.
- **An answer** is compact JSON of at most 25,000 characters. A longer one is cut, says what was shortened, and names the arguments that narrow the tool (§15.7 asked for small defaults). `evidence_list` answers the 20 latest runs unless told.
- **Every tool** carries a title, hints (read-only, destructive, idempotent) and a description of each argument, and refuses an argument it doesn't have.
- **A commit on main the ledger doesn't record** reaches an agent's inbox, with how to record it. Before, only the board and `ledger_check` showed it, so nothing told the agent that made the commit.
- **`task_remove`** (and `tally task remove`) takes a planned task out of the ledger, with a reason. No section above asked for it: an agent that planned a task by mistake had no way to take it back, and it counted against its milestone for good. A landed task can't be removed.

**Built later (2026-11-14):**
- **The rulebook template** (§16.9): `rulebook_get`, `rulebook_adopt` and `rule_tailor`, a section and a source on every rule, and a brief that carries the rules slim. 58 MCP tools.
- **A landed worktree that sits idle is removed** (§15.2): `track_close` deletes build output and keeps notes, and the service closes a landed, idle track after `worktrees.idleMinutes`.
- **Scratch under `.temp/`**: `session_open` and `track_open` answer a `scratch` folder, `.temp/<track>/` in the worktree, and `repo_configure` refuses a `worktreeRoot` outside `.temp/`.
- **Phases and one records commit per phase** (§15.9): `phase_add`, `phase_list`, `phase_close` and `records_commit`, and `records.commitAt`. 62 MCP tools.

**Not built:**
- The board doesn't show a child track under its parent, the context or the activity log.
- Leftover stashes aren't listed among the board's problems (§15.6).
- `tally ledger check` on the command line doesn't print the gaps. `ledger_check` over MCP does.
- There are no command-line verbs for tracks, notes or context.
- A session goes quiet and is closed only where a watcher ticks: in `tally serve`, not in `tally mcp` on stdio.
- Notes and the activity log are never pruned.
- The tools declare no output schema, and their names carry no `tally_` prefix; a client tells them apart by the server's name.

## 18. What only the operator could decide (settled 2026-11-12, as recommended)

The morning's five answers stand (the first repository's cut-over at a quiet moment, the CLI's `--repo`, a repository's name, calls that name no repository, the old URLs' end), except that decision 11 changed one. The operator settled these eleven on 2026-11-12, each as recommended:

| # | decision | recommended |
| --- | --- | --- |
| 1 | **Who runs a repository's commands.** The container has no toolchain. (a) The agent runs scripts tally writes, and tally checks the results. (b) A second, small service on the host runs them for tally. (c) The container is given the host's process namespace and full privileges and runs them itself. | **(a)**: nothing more to install, the output is live in the agent's shell, and no call waits minutes. Its cost is the last paragraph of §14.8: tally trusts the result file. |
| 2 | **The CLI becomes a client of the server** (§14.9), so a script's call fails when the container is down. | yes: one writer ends the lock errors every track reported |
| 3 | **Tally's commits run no hooks and aren't signed** (§14.2). | yes; a check a hook used to make is listed in `commands.checks` |
| 4 | **What the container is given of the host:** the workspace, the one folder repositories can be added from, and the operator's global git config, read-only. | the folder the operator keeps projects in, set once in the compose `.env` |
| 5 | **The operator's actions move to the browser** (§14.3): adding and removing repositories, answers, decisions. Any process on the machine could call them; no MCP tool does. | yes, under rule 11's trust |
| 6 | **Tally creates worktrees and branches, and removes the ones it created** when `git` itself agrees nothing is lost (§15.2). This rewords rule 10, with open item 12. | yes: without it a helper's worktree needs a terminal to make and to clear |
| 7 | **Every track lands on main.** A parent track groups its children and may write their records, and nothing lands into a parent's branch. | yes: one queue and one protocol |
| 8 | **Context is JSON records only** (§16), rules are written only at operator scope, and the first tracked repository keeps its Markdown verbs until a day the operator sets. | yes |
| 9 | **The records commit rides with a landing** for every repository (§15.3), which makes `records.batch` the only behaviour. | yes |
| 10 | **`evidence_run` and `land_run` go at the cut-over** (§17.2), so the tracks' standing instructions change that day. | yes; it follows from decision 1 |
| 11 | **A call that names no repository, once a second one is listed.** The morning's answer was to refuse it. With a sidebar, adding a second repository would then break the first one's callers at that moment. | change it: such a call goes to a default repository, the first one added, until the operator picks another |

## 19. Landings refused early, commands in the agent's shell, reviews, parked parts, brief levels and question ids (0.3.0, built 2026-11-14)

Built from `docs/plans/2026-11-14-1150-landing-evidence-reviews-parked-plan.md`, which answers the review the coordinator of the second tracked repository wrote after its first phase on the upgraded tally. The operator took every recommended answer of the plan's §3, and added three points (19.8).

### 19.1 A landing and the operator checkout (decision 1)

A landing is stopped by an uncommitted file in the operator checkout only when the landing changes that file, and the refusal names the files and the folder. `operatorChanges` reads `git status -z` (a rename by both its paths, the records folder left out); `blockingChanges` is the one function that decides, so the operator can return to "any uncommitted file stops a landing" by changing it alone. The check runs at `land_start` (the named files and the track's own commits, three-dot from main: no ticket is made), at a ticket's turn after the rebase (before any script), after the checks pass (the refusal says they passed), and in `land_run`. An operator checkout off main, or in the middle of a merge, rebase, cherry-pick or revert, is refused at `land_start`. `ledger_check` and an operator's brief answer `checkout: {branch, changed, total}`. Rule 9 is reworded to match.

### 19.2 Commands run in the agent's shell (decision 2)

`TALLY_COMMANDS`, read by one function in core, is `service` (the default: the CLI, stdio and a service on the host, unchanged) or `agent`, which the image sets. With `agent`, `evidence_run` checks the task, runs nothing, records nothing and answers `ran: false` with the runner line (`cd <worktree> && sh .temp/tally/run …`, each word quoted only when it needs it); it is registered as a read. `land_run` is refused there and names `land_start`. Each has a description for each value. A run that exited 126 or 127 is never evidence by any path: one guard serves `evidence_run`, `evidence_record` and the runner's results, and the runner catches it first. A runner result the service refuses leaves a note for its track. The image gains no docker, socket or project tool.

### 19.3 A review is a record (decision 3)

`docs/records/reviews.json` keeps `{id, milestone, task, track, commit, reviewer, verdict, blocking, findings?, summary, follows?, report?, by, at}`; the verdict is `land`, `fix`, `stop` or `waived` (an operator session's). A task's state is its newest review's: none, clear or open. A task gains `landedAt`, stamped when first recorded as landed. With `config.reviews: {required, from}`, a task landed at or after `from` without a clear review is a gap in `ledger_check`, in the board's notes and in `phase_close`'s blockers. A landing is never refused for it. `review_record`, `review_list`.

### 19.4 A deferred part can be parked (decision 4)

A part is `{what, to}` or `{what, parked: {why, decision?, owner?}}`. Parking is an operator session's, or a writing session's that names a decision in the record; who may park is checked where the parts are given, not again when a queued landing is recorded. A parked part is no gap, leaves its task whole and stops no phase. Each part has a state: unplaced, waiting, done or parked. `deferred_list`, `deferred_set`; `ledger_check` answers `parked`.

### 19.5 The brief has levels (decision 5)

`session_open` takes `brief`: `full` (the default, as before), `work` (no rules' text; the project's name and purpose) or `land` (the tasks by id, who works and the rulebook; it reads nothing else). Every level answers `rulebook: {rules, changedAt}` and names its level. An operator keeps the records waiting and the checkout at every level.

### 19.6 Question ids (decision 6)

A question's id is `Q-<row>`, computed; `Q-24`, `Q-024` and `24` are read alike. An operator session may give `question_add` a `number` at or above the next (at most 999 ahead). `question_edit` keeps the old words in `edits`; it is the operator's or the asking agent's on its own track, and a question now keeps the track that asked it. Commit subjects and the inbox say `Q-24`; the CLI's `question answer <row>` and its printed lines are unchanged.

### 19.7 The smaller points (decisions 7 and 8)

Every package is at 0.3.0, and the handshake carries it. Each tool added from 0.2.0 on has `since`; `session_open` and `repo_list` answer `server: {version, tools, newest}`, so a client whose list predates an upgrade can tell. `session_close` answers `records`, a sentence for the records mode; `track_close`'s `cleaned` answers `what`. Waiting records stay in the working tree (decision 7).

### 19.8 What the operator added to the plan

1. `phase_close`'s description names all four of its refusals in `blockersOf`'s order (tasks not landed, unrecorded commits, gaps, queued landings), and a test keeps it so; `phase_list` names them too.
2. `phase_close` answers `withoutBuildLog`, not `missing`, and leaves it out when every milestone has a build-log section. It stops nothing.
3. A records commit's subject is at most 70 characters with its prefix; a longer one is cut at the last ": " or ", " within the limit (else the last space), and the whole sentence goes first in the body. Rule 7 says so.

### 19.9 Stored formats

Every change is an optional field or a new file: a task's `landedAt`, a part's `parked`, a question's `track` and `edits`, `config.reviews`, `reviews.json`. The previous release reads all of them; frozen copies of its ledger and questions schemas are test fixtures. A previous release that writes such a record drops the new fields, so the service and the CLI should run the same release.

### 19.10 The tool list

67 tools, every one with a title, four hints in `TOOL_META` and a strict input. `tools/list` is held under 77,000 characters (compact JSON) by shorter shared parameter texts, and a test guards it. From 0.7.0 one function (`mcp/src/listing.ts`) shapes each tool's entry in the list: it leaves out the input's `$schema` and the `execution` block that says only the protocol's default, and lists a hint only where it differs from the protocol's default (a read lists `readOnlyHint` and `openWorldHint: false`; a write lists `destructiveHint: false` when it destroys nothing, `idempotentHint: true` when it is safe to repeat, and `openWorldHint: false`). A client that reads the list with the protocol's defaults sees the four hints `TOOL_META` gives.

## 20. A Done view, and a board of open work (0.4.0, built 2026-11-16; 0.4.2 after two fixes)

Built from `docs/plans/2026-11-16-1239-done-view-plan.md`. The operator asked for a view of everything completed (phases, tasks, sessions) beside Board, Evidence and Docs, and for a board that shows only what is incomplete or active. The plan's §3 decisions are built as written.

### 20.1 The decisions

1. **The view is called Done**, after Board: Board, Done, Evidence, Docs on a wide screen; Board, Tracks, Graph, Done, Evidence, Docs in the phone's bottom bar.
2. **A milestone is finished** when every task of it has landed on main (or it is marked built) and `ledger_check` lists no gap for it: no deliverable without a task, no deferred part with nowhere to go, no landed task that still needs a review. A part left to a task that exists, or parked, is no gap. This is the line `phase_close` draws.
3. **A phase leaves the board when it is closed**, not when it reaches 100%. An open phase whose milestones are all finished stays, as one line that says an operator session closes it.
4. **Nothing unfinished is hidden.** A closed phase with an unfinished milestone again is back on the board, marked.
5. **A landed task of a milestone in progress** is counted on the board as before, and listed in Done under its milestone, marked as in progress.
6. **Ended sessions are computed from the activity log**, and stored nowhere (rules 3 and 5). A repository with no log lists none and says why.
7. **No MCP tool is added, and no answer loses anything.** `board_get` and `tally status` still answer every milestone; each row gains `finished`.
8. **The percentages do not change.**
9. **The version is 0.4.0.**

### 20.2 One meaning of finished

`summarize` sets `MilestoneRow.finished`: the row's share is 1 or more, and no gap names the milestone, the gaps being `findGaps` and the landed tasks `needingReview` returns. A landed commit not on main already lowers the share. `rowsOf` keeps the milestone's own `finished`, as it keeps its share.

### 20.3 The board

`web/src/open.ts` chooses, in pure functions: a phase is on the board when it is open or has an unfinished milestone, and under it only its unfinished milestones are drawn. A quiet line under a phase says how many of its milestones are finished and opens Done; another after the phases says how many closed phases are in Done; an empty state says when nothing is open. The panel's detail counts open and finished milestones, and the hero draws a line for each phase on the board and one for the closed rest.

### 20.4 Done

- **`GET /done`** answers `{counts, phases}`, built by `doneWork` (`core/src/done/`) from the status the board already shows, so the two never disagree. A milestone is listed when it is finished or has a landed task, with its landed tasks only; a phase when it is closed or has a listed milestone, the closed ones first (latest close first), then the open ones in the board's order. A task is dated by its `landedAt` ("recorded") or else by its commit's committer date ("commit"), read with one `git log` over the ledger's baseline to main; tasks are latest first, undated ones last in the ledger's order. A deferred part carries its state, and why when parked. A closed phase's `closedBy`, `summary` and `commit` (the tip of main it closed at) come from `phaseRows`, so `board_get` does not grow.
- **`GET /done/sessions?limit=<n>`** answers `{kept, sessions, total, earlier?}`, built by `endedSessions` from the activity log: a session is every event with one id, left out while it is open. It runs from its first event to its last; it opened "recorded" when the first is `session_open`, else "first write" (every session before 0.4.0); it ended "closed", "expired" or "unknown"; `writes` counts its other events, and `tasks` the distinct targets of its `task_claim`, `task_land` and `land_start`, at most 8. The newest first; `limit` is 50 unless asked, 500 at most; the newest 120 day files are read, and `earlier` counts the older ones. `kept` is false, and the list empty, where the config does not say `context: "records"` and the log folder is empty.
- **The page** reads both only while Done is shown, and again on each snapshot; loading more sessions asks for a larger limit, so a new snapshot keeps what is loaded. Phases and tasks fold, the first phase open. A failed read says so in a sentence, with the server's reason and a "Try again" button.

### 20.5 The surface

67 tools before and after. Two descriptions change: `board_get` names `finished`, and `activity_get` names the two new events. `tools/list` is 76,411 characters in the image (76,222 before). `/done/sessions` is bounded by `limit`; `/done` carries every landed task and has no bound (a bound by unfolding is left for later). No stored format changes: the activity log gains two values of `verb`, which the previous release reads as events like any other.

### 20.6 Left out

A smaller `board_get` that answers only open work (the largest saving in sight for an agent's context; a decision of its own), `tally status` printing only open work, closed tracks as a third list in Done, ended sessions for a repository with no activity log, a bound on `/done`, a smaller snapshot, one word for a phase (the page says "Stage"), and search in Done.

### 20.7 The fix round (0.4.2)

The planner's check found two flaws in the expiry of idle sessions, both fixed. A failed write of `session_expire` (or a failed read of the log before it) stopped the session from ending and, on the service, the rest of the watcher's pass; now the session is ended all the same, its claims and locks released, the pass goes on, and the failure is the repository's problem, one sentence naming the track and the agent, held for an hour. An end that failed before the session was removed wrote the event again on each pass; now tally looks for the session's event before writing, so a session has at most one. The version counts the two fixes: 0.4.2.

## 21. Commits of records only, command-line writes on record, and an open board (0.5.0, built 2026-11-16; 0.5.1 after one fix)

Built from `docs/plans/2026-11-16-1602-third-review-plan.md`, which answers the third review, written by the coordinating agent of the second tracked repository after two days of use since 0.3.0. Of its eight findings, two became fixes to how records behave (F1, F4), and two became small corrections to the Done build (F6 and F7, with a button's words beside them). Three more (F5, F2 and F3) became four optional parts, and the operator chose one: part D, the open board (F5). Parts E (commits the config tells the check to pass, F2), F (moving a milestone to another phase, F3) and G ("Phase" for "Stage" on the page, F3 too) are specified in the plan and not built, so that they can be later. The eighth finding, a tag for the release, was already done.

### 21.1 The decisions

1. **A commit that changes only files under the records folder is passed over by the check, whoever made it.** The review asked for the narrower rule, only files under the log folder. The wider one is chosen because in the `phase` mode every record waits on disk between commits, so a script that commits a dirty tree sweeps up the ledger or a decision as easily as the log. It weakens no protection: the check has only ever read a commit's subject, which anyone can write.
2. **What the check passes over, it shows.** `ledger_check` lists those commits, so a script that commits records is visible and never silent.
3. **Decisions stay on the command line, and `--operator` stays a declared flag.** No MCP tool is added for them: an operator session is declared in the same way, so a tool would add attribution and no authority, and the activity log gives the attribution without one.
4. **A write made from the command line appears in the activity log under the session `cli`.** Done's sessions leave it out, because it is not a session.
5. **The version is 0.5.0**, the operator's choice: `ledger_check` gains a field, the command line gains options and `board_get` an option.

### 21.2 A commit of records only (F1)

- **One answer for what main still owes.** `owedCommits` (`core/src/ledger/owed.ts`) answers `{ missing, passed }`. `unrecorded` stays the first step, so a commit a record names, or whose subject starts with the records prefix, is no candidate. A candidate that changes at least one file, every one of them under `records.dir`, is passed with the why `records only`. Its files are those changed against its first parent, so a merge is judged by what it brought to main. Git is asked about candidates only, so a clean ledger costs what it did.
- **Every caller uses it:** the check, the status's problems, the inbox notice, `phase_close`'s blockers and `tally ledger check`. None of them names a passed commit. A track's check judges its paths by the same first-parent files.
- **`ledger_check`** answers `passed: { total, shown }`, the newest ten with commit, subject and why. When the total is above zero its text gains one line, such as "the check passes over 3 commits on main that change only files under docs/records". `tally ledger check` prints the same line and keeps its exit code, which counts only what is missing.
- **In the `phase` mode**, a session's close event that waits on disk and is swept up by another commit, a release script's say, now leaves the check clean, and shown.

### 21.3 A decision or an answer on record (F4)

- **The state is said, not guessed.** `tally decision add`, `replace` and `setStatus` take `--state`, one of the five states a decision already keeps: in force, built, partly built, decided, not built, and other. Without it the state is read from the status as before. When that reading gives `other`, the answer says so and names `--state`. Another value is refused, with the five named, and nothing is written.
- **The write is logged.** Where the repository keeps an activity log, each write leaves one event after it succeeds: `decision_add`, `decision_replace` and `decision_status`, each aimed at `<group> / <id>: <state>`, and `question_add`, `question_answer` and `question_edit`, each aimed at the question's id. The event's session is `cli`, its track the main branch, its agent the `--by` value, or `cli`. `add` and `replace` gain `--by` for this, and the record's own `by` stays the operator's, whose decision it is.
- **In the command line's layer.** The event is written by the command, not by core, because the MCP tools for questions are already logged by their decorator. After it, the waiting records are committed when no session is open, as the decorator does. A failed write is said, on the error stream, and the command still succeeds: the decision stands.
- **On the service too.** A command carried out by the service runs the same code, so it leaves the same event.

### 21.4 Three corrections to the Done build (F6, F7)

- **A session's tasks** also come from its `review_record` and `evidence_record` events. An evidence event is aimed at `<milestone> / <task>, <kind>`: the kind that ends it is dropped, so it and `<milestone> / <task>` are one task. Every other target is taken whole (21.8). In the second tracked repository the session that ran both of its lanes, which showed no task, now shows two.
- **The closed-phase line** says how many milestones it holds: "1 closed phase, with 1 finished milestone, is in Done". The two lines under the board then add up to the finished count above it.
- **The button under the sessions** says how many it will load: "Show 7 more" when 7 remain.

### 21.5 An open board for agents (F5)

`board_get` takes `rows`: `all`, the default, as before, or `open`. With `open`, `rows` holds only the milestones that are not finished, and `finishedRows` counts the others. It works with either scope; with `fields`, `finishedRows` stays beside `rows`. Its description says that a whole board may be cut to fit and that a session wants `rows: "open"` unless it asks about finished work, and a cut board names `rows` among what narrows it. In the second tracked repository the whole board is about 55,000 characters and is cut at 25,000, losing open milestones; its open board is 7 rows in about 15,000, whole.

### 21.6 The surface

- **MCP tools:** 67 before and after.
- **Descriptions that change:** `ledger_check` (`passed`), `activity_get` (command-line writes) and `board_get` (`rows`). They were tightened so that `tools/list` stays under the 77,000 characters its test holds on a host. It is 76,589 characters in the image (76,411 before) and 76,991 on a host.
- **Stored formats:** nothing changes. A decision's `state` is a field it already has. The activity log gains six values of `verb` and the session `cli`, which the previous release reads as events like any other; its Done would list `cli` as a session.
- **The command line:** three decision verbs gain `--state`, and two gain `--by`. Nothing is removed.

### 21.7 Left out

- **Parts E, F and G**, the operator's choice, specified in the plan.
- **MCP tools for decisions**, and a history of a decision's earlier states beyond the activity log (decision 3).
- **The dashboard's operator routes** that answer a question or add a decision write no event: they are not the command line.
- **A filter in Done for sessions with tasks.**
- **Not leaving the close event uncommitted in the `phase` mode.** Every record waits in that mode, by design; part A makes the wait harmless.
- **Hiding the records from `git status`**, left out of the 0.3.0 plan for the same reason as then.
- **Removing tools.**
- **A tag as a condition** for a passed commit.

### 21.8 The fix round (0.5.1)

The planner's check found one flaw, fixed. The build cut every task's target at its first comma, as the plan said, so in Done's sessions a claimed, landed or reviewed task whose name has a comma showed cut short, and two tasks that differ only after the comma showed as one. Now only an `evidence_record` target is shortened, and only by the kind that ends it, one of the kinds an evidence record can have; a task's name keeps its commas. A target is cut at 120 characters when it is logged, so an evidence event for a task with a name that long can lose its kind, or part of it, and is then taken as it stands, unless what is left happens to end in a kind's word. The version counts the fix: 0.5.1.

## 22. A lane's tasks on the lane, refused results tried again, failed greens, stale builds, the default named, what a run ran on, limits in tally's words, and a shorter hand-off (0.6.0, built 2026-11-17; 0.6.1 after one fix)

Built from `docs/plans/2026-11-17-0919-fourth-review-plan.md`, which answers the fourth review, written by the coordinating agent of the second tracked repository after 16.5 hours of parallel work on 0.5.1. Of its twelve findings, seven became parts A to G, built here. Two are features left to the operator, parts H (a lane that starts from another lane, F4) and I (records committed by age in the `phase` mode, F8), and the planner added part J (a lighter open board), seen on the service; the three are specified in the plan and not built. F12 asks for nothing.

### 22.1 The decisions

1. **Nothing here refuses what works today.** Planning a task on main from an operator session stays allowed, and a call that names no repository still reads the default: the first tracked repository's scripts rely on both. Each gains a sentence that says what happened (`notice`, and the default's name).
2. **A refused result is tried again by tally, with no new tool,** when the ledger has changed since it was refused. A tool that requeues it would add a step nobody should have to take.
3. **A green that failed is filed as `other`,** as a red that did not fail already is. Records already written are not rewritten: a run record is written once (rule 6).
4. **A stale build warns and goes on.** A script that calls the command line must not stop working because a build is old.
5. **A run records the head it ran on and whether the tree had uncommitted changes,** not the tree's own hash: computing one writes objects into the repository for every run. Attributing a run to a later commit with the same tree is left out with it.
6. **`handoff_read` keeps its default.** The earlier notes are left out only when the caller asks, as `board_get` does with `rows`.
7. **The version is 0.6.0:** two tools gain a parameter, a run record gains two fields, and the command line gains a verb.

### 22.2 A lane's tasks reach the lane, and a refused result is not lost (F1)

- **`track_open` takes `plan: { milestone, tasks }`**, `tasks` in `task_plan`'s shape (`openTrackWithPlan`, `core/src/tracks/plan.ts`). Before anything is made, `plan` is run once against the ledger as it is, with the new track's name, and `assertMilestoneOpen` is asked: a milestone that does not exist, is built or is in a closed phase, and a task that covers what the milestone does not deliver, are refused with no branch, worktree or tracks record made. Then the track is opened as before, and the tasks are planned with the reopened repository, so `assertMayWrite` sees the new track: whoever opened it may write it, as `task_plan` would allow. The answer gains `planned`, the sentence `task_plan` answers, and its `commit` is the plan's when there is one. A plan that fails once the track is made leaves the track open, and `planProblem` says why.
- **`task_plan`** from an operator session with no `track`, while a track opened with `track_open` is open (read from `tracks.json`), answers `notice`: the tasks are on the main branch's track, which tracks are open, and that `track` plans them on one. Nothing is refused.
- **A refused result that names its task is tried again** (`takeResults`, `core/src/records/results.ts`). Each pass reads the ledger's time once, in whole milliseconds. A result under `results/refused/` whose `problem` file is older, and whose `task` field names a task, is claimed as a fresh one is, by renaming it to `<id>.taking`, and recorded by the same path. Recorded, it loses its `problem` and its `untold` mark and moves to `results/taken/`. A result that names no task is never tried again (22.11). Refused again, its `problem` is rewritten and dated with the ledger's time read at the start of that pass, so that it waits for the next change, including one made while it was being judged; the track is told only when the sentence differs from the one it replaces. At most 20 are retried in one pass of one worktree, the oldest first, the rest in the next passes. A retry does not mark the worktree's session as seen. When nothing is refused the cost is one stat of the ledger and one read of an empty or missing folder per worktree; when the ledger has not changed it is one stat per refused result.
- **The note** about a refused result says where it is kept and, for a result that names its task, that it is tried again when the ledger changes. Results refused before this build are retried on the first pass after the ledger changes, and a track is told about one again only when its reason has changed.

### 22.3 A green that failed (F2)

`judgeRed` became `judgeRun`: a `red` is judged as before, and a `green` that did not exit 0 is filed as `other` with the notice "recorded as other, not green: it exited N", kept in the record's note. It holds for `evidence_record`, the runner's results, `evidence_run` and `tally import evidence`, which all go through it. The greens that failed before this build stay as they are.

### 22.4 A build that knows when it is older than its source (F3)

- **The stamp.** `npm run build` ends with `node packages/cli/dist/stamp-build.js`, which writes `packages/cli/dist/build.json`: the version in `packages/cli/package.json` and the time. The script is compiled with the rest of the command line, so the image's build stage, which copies only the package files and `packages/`, writes one too, and the final stage copies it with `dist`.
- **The warning.** `main.js` hands the arguments to `entry`, which compares the stamp in its own `dist` with its package's version before running the command. A stamp of another version, or none, gives one line on the error stream: the version it was built at, the source's, and that `npm run build` rebuilds it. Standard output and the exit code are the command's own. Run from source (a module whose file ends in `.ts`, as vitest runs it), there is no `dist` and nothing is checked. `tally version` gives no warning, since it reports the same.
- **`tally version`** is always carried out on the host, even with `TALLY_URL` set. It prints the source's version, the build's and when it was built, and, with `TALLY_URL`, the service's, which `/api/health` now answers beside `ok`. Its last line says which differ, or that they agree; it exits 1 when the build is not the source's version or has no stamp. A service older than 0.6.0 answers its health without a version, and `tally version` says so.

### 22.5 A read of the default repository names it (F5)

`reading()` (`mcp/src/source.ts`), which every read tool goes through, adds the name when the call has neither a `sessionId` nor a `repo` and the source lists more than one repository (`RepoSource.isOneOfMany`): `repo` in the structured answer. When the answer's text is exactly the JSON of its structured answer, as `ok(value)` writes it, that text is rebuilt from the named answer, so it stays one JSON value and carries `repo` (22.11). When the tool wrote its own text, as `ledger_check` does, one more text part says "read from <name>, the default repository; repo names another (repo_list lists them)". An answer that already has a `repo` key is left as it is; no read tool's answer had one. A refusal is left as it is. With one repository, a `repo` or a session, the answer is unchanged, byte for byte. The size cut still applies to a named answer, and keeps `repo`.

### 22.6 What a run ran on, and where (F6, F7)

- **Where.** The runner records `$(pwd -P)`, the folder it was called from, as `cwd`; it never changes folder, so that is where the command ran. `evidence_run` runs in the worktree and records it, as before.
- **On what.** A run record gains `head` and `dirty`, both optional. The runner already read the head; it now also runs `git -C <worktree> --no-optional-locks status --porcelain -- . ':(exclude).temp/tally' ':(exclude).temp/<track>/tally' ':(exclude).temp/<track>/landing'` before the command, and writes both into its result. `--no-optional-locks` keeps git from refreshing the index, so nothing is written to the index or the object store. The pathspecs leave out what tally keeps in a worktree, also where `.gitignore` does not ignore `.temp/`; a note of the agent's own under `.temp/<track>/`, where `.temp/` is not ignored, counts as a change. The script stays POSIX `sh`, and is rewritten at each `session_open`, so open lanes get it without being reopened. A result from an older runner has no `dirty`, and its record then has `head` alone.
- **Both runners.** `evidence_run` reads the same two with the same arguments (`treeState`, `core/src/records/tree-state.ts`). `evidence_record` records neither.
- **Readers.** `evidence_list` answers them with the record, and `fields` keeps them. The Evidence page shows "head <7 characters>", followed by ", with uncommitted changes" when `dirty` is true; its title is the run's folder.
- **Stored format.** The schema stays 1 and the fields are optional, so a record without them reads. An older build reads a record with them, but its schema strips keys it does not know: when 0.5.1 appends a run to a milestone's evidence file, or indexes runs into it, it rewrites the file, and every record in that file loses `head` and `dirty`. The records themselves stay. Going back to an older build is therefore not free for these two fields.

### 22.7 A refusal says the limit, or the path (F10, F11)

- **Too long.** The SDK validates a call against the tool's zod input schema before tally's handler runs, and answers a failure with its own prefix ("MCP error -32602: Input validation error: Invalid arguments for tool <tool>: ") followed by each zod issue's message and " at <path>". The message comes from the schema, so that is where tally answers: every text parameter with a limit is built by `limitedText` (`mcp/src/limited.ts`), whose error says "<parameter> holds at most <limit> characters; this one has <length>", in the words core already uses for limits. That covers `question_add` and `question_edit`, `context_put.source`, `rule_tailor`'s source, title and text, `review_record`'s reviewer, summary and finding names, and a deferred part's `why` and `owner` wherever one is taken. A finding's name is a record key, which zod refuses as an invalid key; the record's own error passes on the key's message. The listed schemas are unchanged, each `maxLength` with them, and no description grew. The SDK's prefix and suffix stay: changing them would mean replacing a private method of the SDK's server. (From 0.7.0 the prefix is gone, another way: section 23.4.)
- **Not found.** `keptFile` takes the path as given; when a report or a log is not found from a relative path, the refusal adds the worktree it was read against and the absolute folder accepted from any session: the repository's `.temp/` for a review's report, and its `.temp/tally/logs/` for a log (an absolute path elsewhere under `.temp/` is not accepted for a log). An absolute path that is not found is refused as before.

### 22.8 A hand-off without its history (F9)

`handoff_read` takes `history`, a whole number of 0 or more: how many of the latest earlier notes to answer, kept oldest first. With it the answer gains `earlier`, the count left out, and `history: 0` answers the current note alone. Left out, the answer is as before. The description says that a session wants `history: 0` unless it reads how the hand-off changed.

### 22.9 The surface

- **MCP tools:** 67 before and after.
- **Parameters added:** `track_open.plan`, `handoff_read.history`.
- **Answers that gain a field:** `track_open` (`planned`, `planProblem`), `task_plan` (`notice`), a read of the default repository while several are listed (`repo`), `handoff_read` (`earlier`), `evidence_list` rows (`head`, `dirty`); `/api/health` (`version`).
- **Stored formats:** a run record gains `head` and `dirty`, both optional; a runner's result gains a `dirty` file.
- **The command line:** `tally version`, and one warning line on the error stream from a stale build. The first tracked repository's commands are unchanged.
- **`tools/list`** is held under 77,000 characters by its test. To pay for `plan` and `history`, the nested texts of a planned task (which `task_plan`'s description already explains) were dropped, and parameter texts that repeated their enum's values or their schema's own default and maximum, and a few sentences that repeated a parameter's text, were shortened. It is 76,927 characters on a host and 76,551 in the image (76,991 and 76,589 before).

### 22.10 Left out

- **Parts H, I and J**, for the operator to choose, specified in the plan.
- **A tree hash on a run record**, and attributing a run to a later commit with the same tree (decision 5).
- **Rewriting the green records that failed before this build** (decision 3).
- **An option on the runner to choose the folder:** it records the folder it was called from, which is what a replay needs.
- **Recovering the events of the decisions written by the older build.**
- **Fewer operator sessions for bookkeeping** (F12): the review asks for nothing.
- **Refusing a call that names no repository**, and guessing the repository from the caller's last session: the service keeps no caller between calls.
- **Answering an invalid argument without the SDK's prefix**, which would mean patching the SDK. (Done another way in 0.7.0: section 23.4.)

### 22.11 The fix round (0.6.1)

The planner's check found one flaw in how the build behaves and two things to correct before it reached main.

- **A refused result that names no task is not tried again.** The runner's `--task` is optional: a result without one is filed under the task the session open in its worktree holds when the result is taken. That is right within seconds of the run, and wrong for a retry days later, when the session may hold another task. A refused result is now tried again only when its `task` field names a task; one with none stays refused until it is run again with `--task`, and its note no longer promises a retry. A recorded retry also loses its `untold` mark. This was a gap in the plan's rule. The version counts the fix: 0.6.1.
- **A default read's JSON text stays one JSON value.** The build added the sentence about the default repository as a second text part to every default read. A client that joins an answer's text parts and parses them as JSON, as the first tracked repository's script does with the default repository's answers, would no longer parse it. Now an answer whose text is its JSON carries `repo` inside that JSON, and only an answer whose text the tool wrote itself gains the sentence (22.5).
- **A test fixture's two commit hashes** were replaced with invented ones before the branch reached main.

## 23. Cycles, the verbs the ledger and the tracks lacked, a service that keeps house, a list that stays small, and a count of what is called (0.7.0, built 2026-11-21)

Built from `docs/plans/2026-11-20-2112-cycles-work-orders-landing-plan.md`, as amended the same evening: the first of three releases (0.7.0, 0.8.0, 0.9.0). It answers two reviews by the coordinating agent of the second tracked repository and the operator's direction of 2026-11-20: build sessions kept as numbered records, verbs the ledger and the tracks lacked, and a service that survives what the audit found. The operator's word on the tool list was that it stays at 77,000 characters, and that tally counts what is called so tools can be removed by use at the next upgrade.

### 23.1 The decisions

1. **The word is `cycle`.** "Session" stays an agent's session.
2. **A closed cycle takes** the ledger's finished milestones, closed tracks, their evidence, reviews, hand-offs and build-log entries, the whole activity log, the phases closed before the close or by it, and the notes that are done, tally's own or addressed only to closed tracks. **It leaves** the config, the context, every decision and question, checks, plans, documents, reports, the open notes and every id counter.
3. **Tally closes no cycle by itself.** When nothing stops a close, `cycle_list`, `board_get` and an operator session's brief carry a sentence that tells the agent to ask the operator; `cycle_close` takes the operator's words in `said`.
4. **A word for a run is stored as kind `evidence` with a `label`,** so the stored kinds do not grow and an older build still reads the file.
5. **The tool list stays at most 77,000 characters,** paid for by Part T in the plan's order, and the test's number does not change.
6. **The count of calls is not a record and not in git:** it is about tally's tools, not a repository's work.
7. **The version is 0.7.0.**

### 23.2 A build keeps what it does not know (E.6)

Every record read from the records folder and written back keeps the keys its schema does not name, on the file and on each item: the ledger (with its milestones, tasks, deliverables, waits and deferred parts), tracks, phases, decisions, questions, reviews, run records, hand-offs, context entries, notes, the build log and the activity log, and from this release cycles. Their schemas are `z.looseObject`; the small nested "who" objects stay plain. The writers that rebuilt a file field by field (a hand-off, a decisions import, a build-log import) now spread what they read. The config is left as it is: `repo_configure` refuses a key its schema lacks. Rule 8 says so, and that builds before 0.7.0 still drop such keys. The record types stay exact all the same: each exported type is the one inferred from its schema with the loose schema's index signature taken off, on the record and on every nested item (`Exact`, `core/src/schema/kept.ts`), so a misspelt key does not compile; a map such as the usage file's tools keeps its own, and a guard in `core/src/schema/exact.ts` fails to compile when a record type has the signature again.

### 23.3 Paying for the list (Part T)

- **One function shapes each entry** (`mcp/src/listing.ts`), replacing the SDK's `tools/list` handler: no `$schema` in an input, no `execution` block that says only the protocol's default, and a hint only where it differs from the protocol's default (19.10). A client that fills in the defaults reads the four hints `TOOL_META` gives.
- **The shared parameter texts** are said once: `sessionId` "from session_open", `repo` "a repo_list name, else the default", `limit` "at most this many", `fields` "the keys of each item to keep", `cycle` "a closed cycle's number; left out, the current". What a limit keeps and its default are in the tool's description or schema.
- **`land_run` is not registered** where `TALLY_COMMANDS=agent`: it could only refuse there. One rule (`isListed`, `mcp/src/meta.ts`) says what a place lists, and `session_open` and `repo_list` count in `server.tools` and `server.newest` only the tools listed there.
- **The ten longest descriptions** say the same in 5,627 characters where they held 6,062; a test holds them under 5,700. New tools' descriptions hold at most 300.
- **The sizes.** 76,927 characters at 0.6.1 as the host lists it; 66,889 after Part T; 73,220 at 0.7.0 with 72 tools (71,858 and 71 tools where no command runs).

### 23.4 A count of what is called (Part U)

- **Counted** for each tool: `calls`, `refused`, `cut`, `invalid`, `first`, `last`, `days`, and the calls by scope (`operator`, `track`, `none`) and by repository. Nothing else: no argument and no answer of a call, and no session id. Since 0.10.0 there is one exception, named: `lastRefused` holds the first 200 characters of the tool's latest refusal (28.3), which may quote a name the call gave (a lock, a task, a track) or another session's note; a session id in it is kept as `<session>`.
- **Seen.** tally now parses a call's arguments with the tool's own strict schema itself (`mcp/src/decorate.ts`), giving the SDK a permissive one, so a call the schema refuses is seen and counted as `invalid`; its refusal reads "Invalid arguments for tool <tool>: …", without the SDK's prefix. A call to a tool the server does not have is still the SDK's to refuse, and is not counted.
- **Kept** in memory and written atomically at most every 30 seconds and when the server stops: the service's in `<TALLY_HOME>/usage.json`, a server of one repository's (and `tally mcp`'s) in its state folder. The service stops, and writes the count, on SIGTERM, which `docker stop` sends; `tally mcp` also stops when its input ends, which the SDK's stdio transport does not watch for. A write that fails leaves the count to the next flush. A `usage.json` that is not JSON or does not fit never stops a server: it is moved aside as `usage.json.<time>.unreadable`, the count starts empty, and one line on stderr says so. Two servers that keep one `usage.json` (a stdio server and a service on the same home) overwrite each other's counts: each writes what it holds.
- **Read** with `GET /api/usage`, `tally usage` (`--json`; with `TALLY_URL` it asks the service) and the Overview page's "Tools by use": the most called first, each with `chars`, what its entry costs in the list; `never`, the listed tools never called and what they cost together; `since` and the versions served. A tool counted and no longer listed is marked so.

### 23.5 A service that keeps house (Part E)

- **Watchers from the start (E.1).** The hub starts a watcher for every listed repository when the service starts, and looks at the list again at the watcher's interval. Until now nothing ticked until a board was opened.
- **A failed write leaves nothing (E.2).** `writeJsonAtomic` writes a uniquely named temporary file, flushes it, renames it, and removes it when the write or the rename fails. A records commit adds and commits the folder without `*.tmp`.
- **A git call has a limit (E.3):** 60 seconds, or five minutes for `worktree`, `rebase`, `checkout`, `clean`, `cherry-pick` and `reset`; the suite's 18,068 git calls took at most 145 ms. A command stopped at its limit fails with exit 124 and says so, so its operation fails and releases its lock.
- **A lost lock ends one operation (E.4).** proper-lockfile's default throws from a timer and ends the process. `withLock` now notes the loss; the operation fails with `LockLost`, naming the lock, and the next one takes it again.
- **One unreadable file (E.5).** A `tracks.json` or `phases.json` that is not JSON or does not fit schema 1 no longer stops a repository from opening: it opens with the config's own tracks and stages, the board lists the file's problem, `repo_list` and the overview name it, and a write that needs the file reads it and is refused naming it. Where the service holds a whole copy it keeps it until the file is mended. A file that declares a schema tally does not know is still refused (rule 8).
- **An address for each repository (E.7).** `/r/<name>/mcp` serves the same tools; a read naming no session and no repository reads `<name>` and is not marked as the default's; `session_open` there refuses another repository's folder and names its address; the instructions name the repository; an unlisted name is answered 404. `/mcp` is unchanged.

### 23.6 The verbs the ledger and the tracks lacked (Part B)

- **`milestone_edit`** (operator): `name`, `waits` (null clears it) and `drop`: each dropped deliverable gains `dropped: {why, decision?, by, at}` and is no gap in `ledger_check`. A deliverable a landed task covers cannot be dropped; an unknown id is refused with the milestone's ids.
- **`milestone_remove`** (operator): a milestone with no landed, claimed or queued task goes with its planned tasks; its run records stay; the tracks whose tasks waited on it are told. A decision it is removed under is named in its message and commit.
- **`track_edit`** (operator, or the parent's session) widens a track `track_open` made: added paths join its own, no wider than the parent's, the row keeps `widened: [{paths, by, at}]`, and `purpose` is replaced. A track with no paths is already unlimited, and the answer says so.
- **`declared`**: `track_open` and `track_edit` answer the open tracks whose declared paths overlap this track's, with the paths they share. Nothing is refused for it.
- **`track_close` takes `endSessions`**: it ends the track's sessions that hold no claim only when nothing else stops the close. A session that holds a claim refuses first; then a claimed task, a queued ticket, an open child, a branch not landed or uncommitted work refuses, and nothing is ended. The refusal for an open session names `endSessions`.

### 23.7 Words for a run, and a review's own text (Part C)

- `evidence_record`, `evidence_run` and the runner accept the words `check`, `test`, `lint`, `typecheck`, `build`, `integration` and `e2e`, stored as kind `evidence` with `label`; such a run is judged by nothing. Another word is refused with both lists. `evidence_list`'s `kind` matches the label. The runner accepts a digit in a word, and a worktree gets the new runner at its next `session_open`.
- A run record gains `scope` (at most 200 characters): `evidence_record` takes it, and the runner `--scope`.
- `review_record` takes `text` (at most 20,000 characters) in place of `report`: tally writes `<repository>/.temp/tally/reviews/<review id>.md` and records it as the report, with its hash. Both given is refused.

### 23.8 Refusals that say what is accepted (Part D)

An unknown argument is refused by the tool's own strict schema with the tool's parameters: "decision_list takes no 'groups'; it takes group, ids, limit, sessionId, repo"; `repo` given to a writing tool adds that its repository is its session's, and `cwd` given to `session_open` that it takes `worktree`. `limit` holds at most 200 on `evidence_list`, `note_list`, `decision_list` and `question_list`. `capabilities.tools.listChanged` is false.

### 23.9 Cycles (Part A)

- **Records.** `docs/records/cycles.json` (`{schema, current, cycles: [{n, name?, from, to, closedAt, closedBy, said, decision?, summary}]}`); a repository without it is in cycle 1. A closed cycle's folder, `docs/records/cycles/cycle-<n>/`, has the records folder's layout.
- **A view** (`cycleView`, `core/src/cycles/view.ts`) opens a closed cycle as a repository whose records folder is the cycle's, with the base config joined with that folder's tracks and phases and no live state. Every function that writes a record or commits refuses a view (`assertCurrent`).
- **What stops a close** (`cycleState`, in A.4's order): a landing queued or at its turn; a commit on main the ledger does not record; a milestone with landed work that is not finished; a track `track_open` made that is neither carried (it has tasks, all in milestones not started) nor closable now by `track_close`'s rules, checked without closing (`closeBlocker`); a milestone not started in a closed phase; no finished milestone. A track listed in the config is permanent and does not stop a close.
- **The close** (`closeCycle`, `core/src/cycles/close.ts`), an operator session's. It takes the landing lock, then the ledger's, and reads the ledger once for the blockers and the plan. Before it writes anything it takes every other lock the close needs, in one order (tracks, phases, reviews, build log, notes, cycles, then each file it moves); a lock it cannot take ends the close with nothing written, naming the lock. Before it writes anything, at its start and again under those locks, it reads every file a step will read with the schema the step uses (the ledger, tracks, phases, reviews, the build log, notes and cycles); one that cannot be read refuses the close by name, with nothing written and no track closed. Under those locks it closes the closable tracks without their own commits, writes the plan to `closing.json`, carries it out and removes it, and then makes one commit, "records: cycle <n> closed", with the summary as its body, in every records mode but `never`. Every other writer takes the same file locks, so a write made meanwhile waits and is kept.
- **The plan holds decisions, not contents** (`core/src/cycles/plan.ts`): the cycle's record, the milestone, track and note ids archived, the phases the close closes and archives, the close note's words and the moves. Each step (`core/src/cycles/carry.ts`) re-reads its file, filters it by those ids, writes the cycle's part and then the current part, and changes nothing when it finds its work done: a replay does not empty an `other` recorded after the close, and the close note, numbered when it is written, is posted once. A move whose target exists is done and is skipped, and a file made again since stays in the new cycle; a move never replaces a file.
- **A close stopped part way** is finished, never undone, by the next tool call on the repository, the next writing command or the watcher's pass, under the same locks. While it cannot be finished, a tool that writes and a writing command are refused: "a cycle close is being finished: try again in a moment; until it is, a tool that writes is refused" while its lock is busy, and "a cycle close is being finished and could not be finished now: <reason>" otherwise, the reason also on stderr. Reads go on; the watcher skips its pass while the lock is busy and names any other failure as the repository's problem. With no `closing.json`, nothing of this runs.
- **Kept across cycles:** the ledger's baseline becomes main's tip, `other` empties, the milestones not started stay with their planned tasks; review, note and entry counters stay where they were; `milestone_add` refuses an id a closed cycle's ledger holds. Phases whose milestones are all archived close "with cycle <n>"; an open phase stays and is not written to the cycle's folder, which holds the phases closed before the close or by it. A stage the config lists is permanent, as a config track is: its closed record stays in the current `phases.json` as well as going to the cycle's folder, so it reads as closed after the close (the board lists it closed, and Done shows it closed with no milestones). A phase added with `phase_add` leaves with its cycle.
- **Reading.** `cycle_list` answers the current cycle (counts, `complete`, `blockers`, and `ask` once complete) and the closed ones, newest first; with `n`, one closed cycle whole with its totals and parked parts. Nine reads take `cycle` and name it. `board_get` answers `cycle: {n, complete, ask?}`, an operator session's brief the same and a track session's brief `{n}`; `complete` is checked cheapest first.
- **A closed cycle's board** answers no live git state: its tracks are the archived ones, as closed (each with `closedAt`), `time` is the cycle's closing time, `main` its last commit, and there is no origin, no unpushed count and no commits today.
- **The page.** `GET /cycles` and `GET /cycles/<n>/done`; a cycle number of more than 15 digits is refused, quoting what was sent. Cycles sits between Done and Evidence in landscape; on a phone the bottom bar keeps six entries and Cycles is reached from a line at the top of Done. A closed cycle unfolds into its phases, milestones and tasks, read once when first opened, since a closed cycle does not change. When more cycles are closed than the list holds, a line says how many of how many are shown. Long words in a name, a summary or the operator's words break rather than widen the page.

### 23.10 The surface

- **MCP tools:** 72 (71 where the service runs no command). New: `cycle_list`, `cycle_close`, `milestone_edit`, `milestone_remove`, `track_edit`.
- **Parameters added:** `cycle` on nine reads; `track_close.endSessions`; `review_record.text`; `evidence_record.scope`; the run words on `kind`.
- **Answers that gain a field:** `track_open` (`declared`), `board_get` (`cycle`), a brief (`cycle`).
- **Stored formats:** `cycles.json` and the cycles folder; a deliverable's `dropped`; a track's `widened`; a run's `label` and `scope`; a runner's result gains a `scope` file. Outside git: `usage.json`.
- **HTTP:** `/api/usage`, `/cycles`, `/cycles/<n>/done`, `/r/<name>/mcp`.
- **The command line:** `tally usage`. The first tracked repository's commands are unchanged.
- **Going back.** An older build (0.6.1, or a host command line built before 0.7.0 that writes the files beside the service) reads everything 0.7.0 writes. On its next write of a file it drops a deliverable's `dropped`, a track's `widened`, and a run's `label` and `scope`; it does not see closed cycles, and it does not refuse a milestone id a closed cycle holds. So the host's command line is rebuilt, or pointed at the service with `TALLY_URL`, before any of these is used.

### 23.11 Left out

- Asking the operator through the client's own dialog, an Evidence page for a closed cycle, moving a milestone to another phase, and pruning notes in a repository that never closes a cycle (the plan's section 11).
- Counting a call to a tool the server does not have: the SDK refuses it before tally sees it.
- Running the evaluation with a model: it spends a model's tokens, so it is the operator's to order.
- A shorter hold on the ledger and tracks locks during a close. The close holds them across its git reads and the removal of the lanes it closes, so a write made meanwhile waits up to 30 seconds and is then refused with nothing changed, and a close with many lanes to remove can take that long. Accepted for now.

## 24. The operator's word over MCP, links from decisions and tasks, the work order, covering, and role surfaces (0.8.0, built 2026-11-21)

Built from section 5 of the same plan, the second of its three releases, with the planner's notes on it: each part that reads a file and writes it back does so under that file's lock, and its first failing tests are the interleaved and hostile ones.

### 24.1 The decisions

1. **An operator session records a decision over MCP with the operator's own words quoted** in `said`. It is unconfirmed until the operator confirms it on the board. This replaces section 12 row 8 and section 21.1 decision 3 for MCP; the command line keeps `--operator`, and what it writes needs no confirming.
2. **A replacement through `decision_record` is a new claim of the operator's words:** it is unconfirmed again, and a dispute it follows is cleared.
3. **The later of Confirm and Not mine wins** and clears the other; both are the operator's own.
4. **A cited record a cycle's close archived is answered from that closed cycle,** with `cycle`, and never makes a brief fail; one that cannot be read is named as such.
5. **`cited` is whole records, or it names what it left out.** Nothing is cut in the middle of a record.
6. **A role's set is its registration:** a tool outside it is not registered at that address, so it can be neither called nor counted there.
7. **The version is 0.8.0.**

### 24.2 A decision or an answer, recorded with the operator's words (Part F)

- **`decision_record({sessionId, group, text, said, id?, section?, status?, state?, replaces?, accept?, paths?})`**, an operator session's alone. `said` holds 1 to 2,000 characters. The next `DEC-<n>`, after the highest in the file, is taken under the decisions file's lock in the same read and write as the record, so two at once get two ids; where a group's ids are of another form, `id` is required. An existing id is refused unless `replaces: {why}` is given; the old text is then kept in `replaced`. The record gains `said` and `via: {session, track, agent}`; `by` stays `operator`; the status defaults to `in force`. It is logged as `decision_add` or `decision_replace` with the group and id, never the words or the text.
- **`decision_status({sessionId, id, group?, status, state?})`**, an operator session's: `group` only where the id is in more than one. **`question_answer({sessionId, id, decision, said?})`**, an operator session's: the decision must exist; `said` is kept on the answered row.
- **A track session is refused** by each of the three before anything is read, and a session that does not exist is refused by the session lookup.
- **Confirming** (`core/src/records/decision-record.ts`): a decision with `via` and no `confirmed` is unconfirmed. `decision_list` marks it `unconfirmed: true` and takes the filter `unconfirmed`; an operator session's brief answers `decisions: {unconfirmed, disputed}`; the board lists "Decisions to confirm" with Confirm and Not mine (`confirmed: {at}`, `disputed: {at}`), through `POST /api/r/<name>/operator/decisions/<group>/<id>/confirm` and `.../dispute`, guarded as the operator's other routes are. The group and id are matched against the file, never used as a path. The board at `/` calls the same marks at `/api/operator/decisions/<group>/<id>/<mark>` for the default repository. A disputed decision is one of the repository's problems until it is replaced or its status says withdrawn; a withdrawn one leaves the list.
- **Every writing route of a repository,** like the three tools, waits on a pending cycle close and is refused while it cannot be finished.

### 24.3 Links on a decision and on a task (Part G)

- A decision gains `accept` (at most 12 lines of 300 characters, what must be true for it to count as built) and `paths` (globs from the root). A replacement keeps them unless it gives its own.
- A task gains `cites` (the ids of decisions, context entries, questions, notes and reviews it is built to) and `accept`. `task_plan` and `track_open`'s `plan` take both, and a cited id no record has is refused by name before anything is written. A record a closed cycle archived counts.
- **`decisionsToMark`**: `ledger_check` and an operator session's brief name each decision `decided, not built` or `partly built` that a task cites and whose citing tasks, in the current ledger and the closed cycles', have all landed. Only when there is one, so their answers are otherwise as before. Tally sets no status.

### 24.4 The work order (Part H)

- `session_open` takes `brief: "order"`, a track session's (`core/src/context/order.ts`). An operator session that asks for it gets `work`, and the brief says `asked: "order"`.
- **It answers** the track's unlanded tasks with `accept` and `cites`, its hand-off, `cited` (each record once, word for word: a decision's id, group, state, text and accept; an entry's kind, title and text; a question with its meanwhile and answer; a note's text; a review's verdict and summary), the rules in force with text only for `authority` and `safety` and for a cited rule, the entries about the track's paths that are not cited, `working` (the sessions on tracks whose changed files, uncommitted or ahead of main, overlap this track's) with `others` counted, `rulebook` and `cycle: {n}`.
- **A record that changed** is answered as it now stands, with `changed` (replaced, done, retired); one a close archived carries `cycle`; one that cannot be read is `{id, missing}`.
- **The cut** spares `brief.cited` and `brief.rules`. Before the answer is cut, the order fits the rules and then `cited` within 20,000 characters by leaving out whole rules, and then whole records, from the end: `rulesLeftOut` and `citedLeftOut` name their ids and say how to read each. Neither a rule's text nor a cited record is ever sliced.
- **Two rules join the template's `authority` section**: a record wins over a brief that restates it, and the builder says so to the main track before building; a brief cites a record by its id and does not restate it. `note_post` takes `record`, kept as `about.record`, and the main track's inbox shows "request from <track> (<agent>) about <id>: …".

### 24.5 What covers these files (Part J)

`covering({paths?, range?, task?, limit?, sessionId?, repo?})`, a read (`core/src/context/covering.ts`). One of `range` (`<base>..<head>`) and `paths`; both, or neither, is refused. It answers `files` (at most 200) and `filesTotal`, the decisions whose paths match a file, the context entries in force by `context_get`'s rule (an entry with no paths applies everywhere), rules first, `cited` for `task`, and `unplaced`, the count of decisions in force with no paths. No argument reaches git as an option: each side of a range must not begin with a dash or hold a space, and is proved a commit with `rev-parse --verify --end-of-options <side>^{commit}`; git is then asked only with the two full hashes; paths are matched in the process and never passed to git.

### 24.6 A builder's and a reviewer's surface (Part I)

- `/mcp/builder` and `/mcp/reviewer`, and `/r/<name>/mcp/builder` and `/r/<name>/mcp/reviewer`, serve the sets in `mcp/src/roles.ts`: the builder's 24 tools and the reviewer's 15, as the plan lists them. The one-repository server serves the two role addresses too.
- At a role's address `session_open`'s `brief` defaults to `order`, and the instructions are the role's protocol, in order, under 1,500 characters.
- `repo_list` answers `roles`: each role's `address`, `tools` and `allowedTools`, named `mcp__tally__<tool>` as a client names them when it registers the server as `tally`. `GET /api/roles/<role>` answers the same with `protocol` and `agentFile`, a sub-agent definition as text; an unknown role is 404 naming the roles. Tally writes no file.
- A call is counted with `via`: `whole`, `builder` or `reviewer`.

### 24.7 The surface

- **MCP tools:** 76 (75 where the service runs no command). New: `decision_record`, `decision_status`, `question_answer`, `covering`.
- **Parameters added:** `brief: "order"`; `cites` and `accept` on a planned task; `accept` and `paths` on `decision_record`; `record` on `note_post`; `unconfirmed` on `decision_list`.
- **Answers that gain a field:** `repo_list` (`roles`), an operator's brief (`decisions`, `decisionsToMark`), `ledger_check` (`decisionsToMark`), the board (`toConfirm`).
- **Stored:** a decision's `said`, `via`, `confirmed`, `disputed`, `accept`, `paths`; a task's `cites` and `accept`; an answered question's `said`; a note's `about.record`; two rules in the template. Each has a loose schema for parsing and an exact exported type in the guard.
- **HTTP:** `/mcp/builder`, `/mcp/reviewer`, `/r/<name>/mcp/builder`, `/r/<name>/mcp/reviewer`, `/api/roles/<role>`, and the two marks under `/api/r/<name>/operator/decisions/` and `/api/operator/decisions/`.
- **What changes for a caller:** an unknown key inside a nested input (a planned task, a deliverable, `replaces`, a deferred part, and every other object a tool takes) is refused by name with the keys that object takes, as an unknown argument is at the top (`mcp/src/strict.ts`); before, it was dropped silently. The listed schemas are unchanged.
- **`tools/list`:** 76,249 characters (74,916 with 75 tools where no command runs); the builder's 24,450 and the reviewer's 18,438. A listed input leaves out `additionalProperties: false` (the planner's T.5); the server still refuses an argument a tool does not take, naming those it takes.

### 24.8 Left out

- Asking the operator through the client's own dialog (the plan's section 11).
- Command-line verbs for the new tools: the command line keeps what it has, and its decisions need no confirming.
- Nothing else: the strict planned tasks first left out here were built before the release (24.7, what changes for a caller).

## 25. Landing options, checks made by hand, releases, a trial tree and hints (0.9.0), with its fix round (0.9.1, built 2026-11-21)

Built from section 6 of the same plan, the last of its three releases, with the planner's notes on it, and then from the fix round that followed the review of 0.8.0. 0.9.0 was not released by itself: the parts and the fix round ship together as 0.9.1.

### 25.1 The decisions

1. **Each commit is checked alone,** with the checks its own files choose, unless a landing asks for its tip only, which its record says; a repository can refuse that. This rewords `RULES.md` rule 9 and 14.1.
2. **A cancel and the advance of main are decided under one lock,** the landing lock: a cancel either wins (main is not advanced) or is refused as landed, never both.
3. **The script signals only a process group it made for the check,** proved neither its own nor 0 or 1; where it cannot make one, it signals the check's one process and says what it could not stop.
4. **A release is marked in main's order:** one at a commit before the latest release's is refused, not reordered, since a release's tasks are counted from the one before it.
5. **Tally removes only what it made:** a trial is recorded before anything is made, and its end removes only what the record names.
6. **A hint never refuses,** and one that orders is marked `suggestion: true`.
7. **The whole tool list may hold 80,000 characters** for this release (25.9).
8. **The version is 0.9.1.**

### 25.2 Landings that cost less, and one that can be stopped (Part K)

- **Checks chosen for each commit** (`core/src/land/path-checks.ts`): with `commands.checks`, each commit runs the checks whose paths match the files it changes against its first parent (`git diff -z --name-only --no-renames <commit>^1 <commit>`), so a merge in the range is checked by the commits the rebase leaves. A commit no check covers is refused when the turn is prepared, before any check runs, naming it and its files.
- **The tip only:** `land_start` takes `check: "tip"`; the script checks the last commit with every check the landing's files choose. The ticket, the landed task (`checked: "tip"`) and Done say so, and `ledger_check` answers `tipOnly` when there is one. `commands.landing.tip: "never"` refuses it at `land_start`. With no `commands.checks`, a tip landing runs the track's test on its last commit.
- **A cancel at the turn** (`core/src/land/cancel.ts`, `land-stop.ts`): `land_cancel` takes a ticket at its turn under the landing lock, writes `cancelled` to the turn's owner file, undoes the landing's own commit as after a failure, and refuses a ticket already landed. The script learns of it at its 5-second beat: it stops the running check (TERM to the check's own process group, KILL ten seconds later), runs no further commit, exits 3, and never advances main, which only the service does when it takes the result. Each check runs under `setsid`, with `--wait` where the installed one takes it; with no `setsid` it signals the check's process alone and says so in the log. `commands.landing.stop`, run once after a cancelled or failed turn with a 60-second limit, is for what a check started elsewhere; its failure is reported and changes nothing else.

### 25.3 A check made by hand (Part M)

`evidence_manual({sessionId, milestone, task, who, result, steps, device?, build?, note?, attachments?})` records into `docs/records/manual/<milestone>.json`, a new file with its own lock, under which a check's id (`manual-<n>`, per milestone) is taken. Each attachment resolves, links followed, to a file under the repository's `.temp/`, at most 200 MB and 10 to a check; its size is read before a streamed hash, and it is never copied. `evidence_list` answers `manual`, the count for what was asked, and with `kind: "manual"` the checks. A cycle's close moves an archived milestone's file and leaves a carried one's. The builder's address lists the tool; the Evidence page lists checks under their task.

### 25.4 Releases (Part N)

- **`release_mark({sessionId, version, commit?, notes?})`**, an operator session's (`core/src/releases/`): the version matches a strict pattern (letters, digits, `.`, `_`, `+`, `-`; no `/`, no `..`, no leading `-`) before it is stored or put into a path; the commit is proved a commit as `covering` proves a side (now `core/src/git/proved.ts`, shared) and must be on main. `docs/records/releases.json` is a new file under its own lock; it stays in the current folder at a cycle's close.
- **`release_list({version?, limit?, sessionId?, repo?})`** answers the releases newest first, 10 unless `limit` says, each with its tasks computed from the current ledger and the closed cycles' (landed on main after the release before it and at or before its commit, by milestone), `whatsNew` where `releases.notes` names a path holding `{version}`, and `unreleased`.
- `/api/cycles` and the Cycles page name each cycle's releases, those whose commit lies in its range.

### 25.5 Hints (Part O)

- **`oldestQuestion: {id, days}`** on `board_get` and an operator session's brief, once an open question is older than `questions.nudgeDays` (2 unless the config says). A question with no time it was asked is passed over.
- **`under`** on a task: the open questions whose meanwhile it was built on, from `task_plan`, `land_start` (carried on the ticket to the recorded task; refused without a milestone and task) and `task_land`; an id that is not an open question is refused by name, and one given again replaces the list. `question_list` answers `provisional` beside each open question, and Done marks such tasks. Answering the question, by `question_answer`, the command line or the operator's route, posts one note from tally to the main track naming that work, inside `answerQuestion` after its commit, so the command line prints what it printed before.
- **`track_list` with `order: true`** answers `ahead` (each open track ahead of main: its commits, changed files and the tracks it overlaps), `landOrder` (what others wait on first, then a track no other overlaps, then the overlapping ones, the smallest first, each with its reason) and `suggestion: true`. Its git calls carry the limits of 23's E.3, and the answer goes through the size cut.

### 25.6 A trial tree (Part L)

- **`trial_start({sessionId, name, tracks})`**, an operator session's (`core/src/trials/`): the trial is recorded in the runtime state (`trials.json`, beside the landing queue) before anything is made, then the branch `trial/<name>` at main's tip, a checkout under `.temp/tally/trials/<name>`, and each named track's commits ahead of main (`--no-merges`) picked in the order given as tally's own commits (its identity, no hooks, git's long limit), each pick recorded. A track is matched against the open tracks and never passed to git unproved. A branch or folder of that name tally did not record is refused by name. At a conflict the picks are aborted and everything named in the record removed, and the refusal names the track, the commit and the files.
- **A stop halfway** leaves the record; the next `trial_start` of the name, or `trial_end`, removes what it names.
- **Runs** in a trial go through its own runner, which needs `--task`; each is recorded against that task with `trial: {name, head}`, by a runner session on the main track. No session opens in a trial's checkout, so a trial lands nothing. `track_list` answers the open trials, and one open for more than a day is a problem.
- **`trial_end({sessionId, name})`** follows `track_close`'s rule: uncommitted work in the checkout (outside tally's own `.temp/tally/`), or commits on the branch or in the checkout beyond the picks, are named and the end refused. Otherwise it removes the checkout and the branch; run logs stay under `.temp/tally/logs/`.

### 25.7 The surface

- **MCP tools:** 81 (80 where the service runs no command). New: `evidence_manual`, `release_mark`, `release_list`, `trial_start`, `trial_end`.
- **Parameters added:** `land_start.check`; `under` on `task_plan`'s tasks, `land_start` and `task_land`; `track_list.order`; `kind: "manual"` on `evidence_list`.
- **Stored:** a task's `checked` and `under`; a run's `trial`; `manual/`; `releases.json`; a decision's `statusVia`; an answered question's `via`; a closed track's `keptFolders`; `kept` in `closing.json`; `commands.landing.tip` and `stop`, `releases.notes` and `questions.nudgeDays` in the config. Each record has a loose schema and an exact type in the guard.
- **`tools/list`:** 79,623 characters with 81 tools (78,313 with 80 where no command runs); the builder's 25,647 (25 tools) and the reviewer's 18,094 (15). The listed inputs leave out zod's safe-integer bounds, as they leave out `additionalProperties: false`; a number past them is still refused.

### 25.8 Left out

- A release's tasks counted for a release marked out of main's order: such a release is refused instead.
- Command-line verbs for the new tools.

### 25.9 The fix round (0.9.1), and the limit of 80,000

- **A dispute cannot vanish while the decision stays in force.** Withdrawn is decided in one function from the status and the state together: a status that begins with `withdrawn`, in any case, and the state `other`. Setting such a status stores `other` and refuses another explicit state, through `decision_status` and the command line alike. On a disputed decision `decision_status` refuses any status that is not a withdrawal and names the three ways a dispute ends: a replacement through `decision_record`, the operator's Confirm, or a withdrawal.
- **A builder sees which decisions are unconfirmed or disputed:** the work order's `cited` and `covering` mark them (`unconfirmed: true`, `disputed: true`), a withdrawn one cited says so in `changed`, and both role protocols say a disputed decision is not built to.
- **A file that does not parse no longer refuses `ledger_check` or an operator's `session_open`:** both name it among their `problems`. Whatever else makes a brief fail, `session_open` answers the session it opened with `briefProblem`, and ends the session before refusing if its runner or scratch folder cannot be made.
- **A status change or an answer over MCP is traced on the record:** `statusVia: {session, track, agent, at}` on the decision, `via` on the answered question; the command line writes neither, and its status setting drops an earlier session's `statusVia`. This adds to what 24.2 guarantees: a status change made by a session is traced, and is not put to the operator for confirming as a decision's words are.
- **Small:** `decision_record` refuses an id that differs from one of its group's only by letter case; `covering`'s two guards on a range's sides each have a test that fails without it; the cited records' reads return their problems instead of pushing onto their caller's list. `decisionsToMark` already left out a withdrawn decision, whose state is `other`.
- **What closed lanes kept is grouped by cycle** (the operator's ask): a track's close stores its kept folders on its record (`keptFolders`); a cycle's close moves those of every archived track to `.temp/closed/cycle-<n>/` under their own names, one decision in `closing.json` and one step per folder, never replacing a folder there and finished after any stop; a track closed earlier is matched by its exact name and the stamp's own form. `cycle_close` answers `keptMoved`, `cycle_list` a closed cycle's `kept`, and the Cycles page shows it. Nothing of it is in git.
- **The landing script** removes a check's group and pid files as soon as the check returns, so a stop between two checks signals nothing, and uses `setsid --wait` where it can.

The last pass, after a second review of the whole tip:

- **A write begun before a close and made after it is never stranded** in the current folder: the close plans the move, and takes the lock, of every archived milestone's evidence and manual file and every archived track's hand-off whether or not it exists, and the evidence writer, the evidence importer, a check made by hand and a review read the ledger again inside their file's lock and refuse a milestone a close archived, naming its cycle. A build log section for such a milestone is refused inside its lock, and a hand-off is written only while its session is open. A runner's result for an archived milestone is refused once, its track told once, and never tried again.
- **A landing that checks its tip only** needs a milestone and task, so the mark is written on the task; the line that says how to finish a failed record names it, and `tally task land` takes `--checked tip`. An empty commit is landed with no check, and the log says so.
- **`trial_end`** takes the trial's waiting run results first and refuses while one is held with a problem; a trial's folder and branch are derived from its name and a record that names others is refused; when git keeps the branch, the answer says so.
- **A revision read back from a record is proved before git sees it:** a release's stored commit, a cycle's bounds and the ledger's baseline go through `provedCommit` (a baseline that does not prove is the ledger's problem and a blocker of the close); the shared helpers and the trial's and the inbox's logs put `--end-of-options` before the revision; and the config refuses a branch name that begins with `-` or holds a space.
- **Small:** a closed lane's kept folder moves only if it is a direct child of `.temp/closed/` (any other is answered as `keptNotMoved`); archived work built under a question is named with its cycle; `session_open` answers `briefProblem` for any error its brief meets; the stop's second signal is sent only if the check's file still names the same number.
- **A fourth way a dispute ends,** beside the three that `decision_status` names: the command line's `decision replace --operator`, the operator's own hand, which replaces the record and drops `via` and `said`. Nothing stops an agent from typing that flag on the operator's machine (rule 11).
- **The limit.** With the five tools of 0.9.0 the whole list could not stay within 77,000 characters: after the planner's T.5 and T.6 and the bounds it held 76,292 with 77 tools, and the hints' parameters and the four tools of releases and the trial tree needed about 3,300 more. The operator raised the limit to 80,000 for this release on 2026-11-21; it is to come down again when tools are removed by their use at the next upgrade. The role lists stay within 30,000 and 22,000.


## 26. Version 2 of the MCP SDK, both protocol revisions, a trial of asking the person, and the page tabs (0.9.2), with its fix round (0.9.3, built 2026-11-21)

Built from the plan of 2026-11-21 (`docs/plans/2026-11-21-1051-sdk-v2-both-revisions-plan.md`), with the seven corrections of the planner's review of its Parts A and B folded in, and then from the fix round that followed the planner's final review (26.11). 0.9.2 was not released by itself: the parts and the fix round ship together as 0.9.3. No listed tool is new and no stored format changes: going back to 0.9.1 is free.

### 26.1 The decisions

1. **What 0.9.2 is:** the move to version 2 of the SDK, both protocol revisions, a trial of asking the person, the page tabs, and four small items.
2. **Both revisions are served,** at every address and on stdio: 2026-07-28, which the operator's client asks for first, and the 2025 ones served before.
3. **A 2025-era request is answered as 0.9.1 answers it:** one JSON body, by the transport the codemod keeps, behind the SDK's own classifier. The SDK's own 2025 leg is not used: it answers such a request as an event stream.
4. **Asking the person is a trial only:** one tool at its own address that writes nothing (26.6).
5. **A client of version 1 of the SDK stays in the tests,** as a root devDependency used by one test file; the image is built without it.
6. **A call to a tool the address does not serve** is the SDK's protocol error `-32602`, `Tool <name> not found`; tally does not wrap it.
7. **Tally declares `tools.listChanged: false` on both revisions** (26.3). The plan had listen streams served and held; what a real client did settled it otherwise.
8. **The limits on `tools/list` are unchanged** (80,000, 30,000, 22,000), and the list is the same byte for byte.
9. **The version is 0.9.3.**

### 26.2 The move (Part A)

- **The record first.** Before any package changed, `server/tests/surface.test.ts` recorded the SHA-256 of the compact JSON of the `tools` array, read over the wire at `/mcp`, `/mcp/builder`, `/mcp/reviewer`, `/r/<name>/mcp` and its role addresses, and where no command runs (81 tools and 79,623 characters; 25 and 25,647; 15 and 18,094; 80 and 78,313), and `older-client.test.ts` what a bare POST with no handshake gets at each: one JSON body, a default read whose text is one JSON value carrying `repo`, tally's refusals word for word, a GET that opens an event stream and a DELETE answered 200. One changed description fails the fingerprint.
- **The packages.** The SDK's codemod (2.4.0) rewrote the imports of `packages/mcp`. By hand: `@modelcontextprotocol/server` is the MCP package's dependency, `client` and `core` are for tests; zod is `^4.2.0` wherever declared, one copy installed; the input schemas come from zod's own `toJSONSchema` (draft 2020-12, input side), identical for every tool once `$schema` is stripped; tally keeps its own narrower `CallToolResult`, since the SDK types `structuredContent` loosely. A guard test refuses an import of version 1 anywhere in a package's source or tests but the one older-client test, and another that a package imports what it does not declare (it found `graceful-fs` in a core test and `zod` in the cli's and the server's source, each installed only through another package).
- **The one answer that changed** is decision 6's; `GUIDE.md` 10.23 says so.

### 26.3 Both revisions over HTTP (Part B)

- **Routing** (`mcp/src/endpoint.ts`): `isLegacyRequest` classes each request. A 2025-era one is answered by `WebStandardStreamableHTTPServerTransport` with JSON answers, from a fresh server; a 2026-07-28 one by `createMcpHandler` with `legacy: "reject"`. Served by the SDK's own 2025 leg instead, the older client's wire test fails 22 of 22.
- **One handler for each address,** made on first use and kept (`server/src/endpoints.ts`): the service's three, `/mcp/ask`, and each listed repository's, keyed by its name and folder. A repository taken off the list, or listed again at another folder, has its handler closed when the hub next reads the list; a request that took the old handler and has not yet reached the SDK is handed to the address's handler now (the new folder's, or the answer that the repository is not listed).
- **The stop.** Each handler counts its calls in flight. A stop ends its streams at once, waits up to `STOP_GRACE_MS` (5 seconds; the container is killed ten after it is told to stop) for its calls, writes one line naming each call it gave up on, and only then closes the SDK's handler, which would otherwise abort a 2026-07-28 call in flight and answer it 499 while the tool ran on. The HTTP server stops accepting first, and when the stop begins it arms a cut for the grace and half a second more: whatever connection is still open then is ended, though an idle service stops at once and a call in flight still has its whole grace. The cut does not wait for the handlers' close to return, and the line for a call given up on names it from what is known at that moment (the request's `mcp-method` and `mcp-name`, or its body if the body has come), never waiting for a body, so a POST whose body stalls cannot hold the stop; it is named "a request". Besides MCP calls the cut ends a board request, or a host command's long poll for a landing, still open at that moment, where 0.9.1 waited for it without limit; the landing itself goes on and is on record. A call that outlives the grace still writes its record, but is not counted, since the count is flushed before it ends; on 2026-07-28 its caller gets an empty 499, on the 2025 revisions the cut. A request that arrives meanwhile, or finishes reading its body only after its handler closed, is refused with 503, `Retry-After: 1` and a JSON-RPC error in tally's words that says to call again; nothing is logged for it. A server of one repository does the same, and now has the service's guard and answers an error as the service does.
- **Listen streams, and what was found.** The SDK acknowledges a `subscriptions/listen` and ends it at once when the server honours nothing in its filter, which it does when the server declares `tools.listChanged: false`. The build first declared `true` on 2026-07-28 so that the stream would stay open, as the plan expected. The planner then ran Claude Code 2.1.327 against each: with `true` it held one listen stream for the whole session; with `false` it sent `server/discover`, `tools/list` and its calls and no `subscriptions/listen` at all. So tally declares `false` on both revisions, which is true (the list changes only with a release), and holds no stream for any session. A client that sends a listen anyway is acknowledged and the stream ended; nothing stays held. The measure the plan asked for was taken while streams were held: 50 streams for a minute beside 500 calls took the process from 198 MB to 1,125 MB of resident memory and back to 212 MB once collected, the swell being the server built for each request, not the streams. It no longer describes the service.
- **An older client's GET** opens an event stream, as in 0.9.1; it is held only while that stream is open and let go when it ends, is cancelled or its client leaves, so a refused GET (406 without `Accept: text/event-stream`, as a browser sends; 400 for an unknown revision) holds nothing. New from version 2 of the SDK: such a stream carries a keep-alive comment every 15 seconds, which 0.9.1 did not send.
- **What 2026-07-28 adds around an answer:** `tools/list` is 139 characters longer at each address (`resultType`, `ttlMs: 0`, `cacheScope: "private"` and the server's name and version in `_meta`), and each tool's answer 106 (`resultType` and the server's name and version). All of it is outside the `tools` array, which the limits count.
- **The SDK's limits now apply, with one number on both revisions:** a body over 4 MiB is refused with 413 before it is read, and a POST that is not JSON with 415, in the SDK's words.
- **The SDK's lines in the log.** The handler takes the SDK's default `responseMode`, `auto`, which answers one JSON body unless a tool sends a message before its result; no tool of tally does, and a test holds every answer on 2026-07-28 to one JSON body. With `json` the SDK warned on the console each time a handler was made. An error inside its handler writes one line (`tally's MCP handler on 2026-07-28: …`).

### 26.4 Both revisions on stdio (Part C)

`tally mcp` serves through the SDK's stdio entry, which pins a connection to the revision of its first exchange. The command ends on the end of its input, on SIGINT and on SIGTERM, and now also when its output is closed or broken, for which the entry gives nothing to wait on; the count is written first on each path. `npm run smoke` starts the built command on a scratch repository, lists and reads on each revision, checks one refusal, and exits 1 on a failure. The suite drives the command's own function over pipe streams rather than the built command, since no test depends on a build and two suites run side by side (26.8).

### 26.5 The gated check

`server/tests/check-serve.test.ts`, skipped unless `CHECK_PORT` is set, serves the service app, its pages included, with two scratch repositories on `127.0.0.1:<CHECK_PORT>` for `CHECK_SECONDS`, and writes each MCP request's path, method, revision and status to the file `CHECK_OUT` names. It refuses 47560. It is the test harness with a port, not `tally serve`.

### 26.6 A trial of asking the person (Part D)

- **The pipeline:** a round that answers `input_required` goes back to the client untouched, not decorated, cut or counted; the call that finishes is treated as any call. This holds for every tool.
- **`ask_trial`** at `/mcp/ask` and nowhere else (`mcp/src/tools/ask-trial.ts`, `ask.ts`): in no other list, not counted, its meta outside the listed table. It asks with a form (`confirm`, `said`) and answers `asked`, the action, `confirmed`, `said` and `waitedMs`; a decline or a cancel with a note that a client with nobody at hand cancels at once; `asked: false` with the reason where the connection cannot carry a question. The question and the time are sealed into the request's state by the SDK's codec with a key made when the process starts, and the finishing round answers from them; a state the process cannot open, or older than an hour, is refused with a sentence to call again. A sealed state can be sent again within its hour and answers with the question sealed in it; nothing is written, and the client relays the person's answer in any case. It writes nothing.

### 26.7 The page tabs (Part E)

In the wide layout the middle column and its panel shrink to their track (as grid items they had kept their content's width and run under the Graph panel), its head and the tabs wrap there, and where the repositories list takes the width the side columns give the middle more room, judged by the board's own frame (a size container) rather than the window. Measured in headless Chromium at 1024, 1150, 1280, 1366 and 1440 px with the list open and collapsed: each tab is the element at its own centre, no panel overlaps another, and the page does not scroll sideways. Where the frame is 800 px or narrower (a window of 1024 px with the list open, where the middle column is about 231 px), the Overall panel takes one column and a stage's line keeps its bar at least 3em, so its percentage is no longer under the Graph panel's head and nothing in the middle column is wider than the column. The narrow layout does not change.

### 26.8 Small items (Part F)

- **Tests that assumed a quiet machine.** Two copies of the suite side by side at full parallelism failed six tests in ten runs on the base. The watcher takes a clock, so the test of a held failure moves time itself; the test of a lost lock waits for the lock file's own `stat` to call back; the runner's record is awaited for 15 seconds, not 3; and the suite's window for a test is 30 seconds for every test (`vitest.config.ts`), in place of vitest's 5, since tests that run git many times took more than 5 under that load and under a second alone. The product's timings are unchanged. The same proof, run again at the end, found a real leak, which is fixed: a pass of the hub over the list that was under way when the hub stopped could start a watcher after the stop, which went on writing under the repository's state; the stop now waits for the pass, and a stopped hub starts no watcher. It found three more tests bound to time: a live repository's stamp taken after the test's write, two board answers falling on two sides of a minute, and a test that ended while the call it had abandoned still wrote. The last run of the proof was green ten times in ten.
- **The objects that say who** opened or closed a track or a phase, and who widened a track, are read loosely and keep what a later build adds. Found of the same kind and left: the ledger's `dropped.by`, a review's `by`, a cycle's `closedBy`, a decision's `via`, `confirmed` and `disputed`, a note's `from`, a context entry's `by`, an evidence run's `log`.
- **The writers of `tracks.json`, `phases.json` and `cycles.json`** refuse a closed cycle's folder, naming the cycle: the three functions the plan named. `writeCycles` has no caller, since the close writes `cycles.json` itself in the current folder; the other writers rely on `assertCurrent`, or on no write tool taking a cycle.
- **The test of the landing script's `setsid --wait`** passed with or without `--wait`; it is replaced by one that fails without it.

### 26.9 The surface

- **MCP tools:** 81 (80 where the service runs no command), unchanged, and `ask_trial` alone at `/mcp/ask`.
- **`tools/list`:** 79,623 characters with 81 tools (78,313 with 80); the builder's 25,647 (25), the reviewer's 18,094 (15); the same byte for byte as 0.9.1.
- **Addresses:** `/mcp/ask` is new. **Commands:** `npm run smoke`. **Stored:** nothing new.

### 26.10 Left out

- Asking the person on `cycle_close` and `decision_record`, a 2025-era wiring with sessions so that an older client could be asked over HTTP, cache hints for the tool list, a refusal of tally's own for a tool outside a role's set, a shorter hold of the locks during a cycle's close, removing tools and lowering the 80,000, output schemas: as the plan's section 10.
- The other objects of 26.8's second item.
- As in 0.9.1 (both images behave the same): on stdio an answer still pending when the input ends is not written (three lines piped into `tally mcp` get the answer to `initialize` and not the tool call's); `tally mcp` does not end when its input closes with an error and no end; a broken output pipe exits before the count is written (`cli/src/io.ts`); two requests that read different lists at the same moment can each replace the other's handler, and after three tries one is told tally is stopping when it is not.

### 26.11 The fix round (0.9.3)

The planner's final review of 0.9.2 checked the build with a real client and the first tracked repository's script against the gated check, the pages in a real browser at the five widths, and the image's service app in process, and found two things to fix:

- **A request whose body never arrives held the stop.** A POST that sent its head and part of its body and then stopped was given up on after the grace, as it should be, but the handler's close then waited for the body to name the call in the log, so the close never returned, and the cut, armed only after the close, never came. The stop ended only when the client left, or Node gave up on the request after 300 seconds; in the container the kill came first. 0.9.1 also waited on such a request without limit. Now a call in flight is named from the request's head (`mcp-method`, `mcp-name`) and from its body only once it has come, as "a request" when nothing is known; the cut is armed when the stop begins, for the grace and half a second; and a request that finishes reading its body only after its handler closed is handed on, so a stopping service answers it 503 with nothing in the log. Measured over a real socket with a grace of 300 ms: the service with such a request alone, beside a whole call, and with the method and tool named in its head, and a server of one repository, were all still stopping after 9.2 seconds; now each settles within 2.3 seconds. With its handler being handed over (its repository taken off the list) it settled before and after.
- **One line of the Overall panel at the narrowest wide layout.** At a window of 1024 px with the repositories list open, each stage's line was wider than the middle column: in headless Chromium the column's `scrollWidth` was 287 against a `clientWidth` of 231, each stage's bar had no width, and each percentage lay under the Graph panel's head. Where the board's frame is 800 px or narrower, the Overall panel now takes one column and a stage's line keeps its bar at least 3em: the column fits, each percentage is the element at its own centre, and each bar is 45 px. Every other width measures as before. Left as found, since they fit their column: the stage bars are 0 px at 1150 px with the list open and at 1024 px with it collapsed, 1 px at 1366 px open and 15 px at 1280 px open.

## 27. An idle close that cannot fill a disk, and a board that redraws after a confirm (0.9.4), with its fix round (0.9.5, built 2026-11-26)

Built from Parts A and B of the plan of 2026-11-26 (`docs/plans/2026-11-26-0941-idle-close-board-roles-trim-plan.md`), its first release, and then from the fix round that followed the planner's review (27.7). 0.9.4 was not released by itself: the parts and the fix round ship together as 0.9.5. Two reports of one bug, a close of an idle track that failed on a named pipe in the track's scratch, tried again on every tick of the watcher and left a partial copy each time until a shared disk was full, and one report of a confirm on the board that seemed to do nothing. No listed tool is new or changed, and no record's format changes; the service's state gains one field. Going back to 0.9.3 is free, and loses only the memory of a failed close.

### 27.1 The decisions

1. **The close still copies,** and does not move the scratch folder: a copy leaves the worktree whole until `git worktree remove` has succeeded.
2. **A failed idle close is tried again after 5, 10, 20, 40 and 60 minutes,** each counted from the latest failure, six tries in all, then never by itself.
3. **The floor is 1,024 MB** left free on the disk that holds `<repo>/.temp/closed`, after the copy.
4. **A track the config lists is still refused** (RULES.md rule 10); the refusal says how to retire one.
5. **No tool's description changes.** `skipped` and `leftOut` are in `track_close`'s answer only; its description names them in the next release.
6. **No close ends with a note in neither place.** Once git has started to remove the worktree, the kept copy is never discarded.
7. **The version is 0.9.5.**

### 27.2 The idle close (Part A)

- **A failed keep leaves nothing** (`tracks/keep.ts`). Whatever throws after the folder under `.temp/closed/` is made removes that folder before the error leaves, and nothing else; the discard first makes each folder in it writable by its owner, so a read-only folder copied before the failure does not hold it. The error that leaves is the copy's own; if the discard fails all the same, that sentence goes on with the folder that was left.
- **A worktree tally can remove** (`tracks/removable.ts`). Before anything is copied, the close makes every folder under the worktree readable, writable and searchable by its owner, through a step passed in as the reader of free space is (by default a `chmod` that adds the owner's bits), since git cannot remove a worktree that holds a folder its owner cannot write, and stops part way. A folder with entries in it that the step cannot make so, such as one another user owns, refuses the close before anything is copied or removed, naming the first five by path inside the worktree with the total and saying to remove them or change their owner. A locked worktree (`git worktree lock`) is refused there too. After the copy, each folder of the kept copy is made writable by its owner, so the operator, and tally, can delete it; files keep their modes.
- **Only what can be copied is kept.** Regular files, folders and symbolic links are copied, a link as a link whether or not its target is there; a named pipe, a socket or a device is skipped and counted. Every entry is judged with `lstat`, so a broken link at the top of the scratch no longer throws before anything is copied (a second way into the same loop, which no report named). A tree of folders and skipped entries alone is not worth a folder. The answer gains `skipped`, `{ total, paths }`: how many, and the first five by path inside the worktree, sorted; the idle close's note says the same in a sentence, with "and N more" past five.
- **The configured temporary folder is not kept.** When `commands.tmpdir`, with `{track}` replaced as the runner replaces it, names a folder strictly inside the worktree's `.temp/`, that folder is left out of the survey and the copy, and the answer (`leftOut`, its path inside the worktree, when the folder is there) and the note say so. A tmpdir elsewhere changes nothing, and so does one that names the track's own notes folder itself (`.temp/{track}`), which would otherwise take every note with the worktree.
- **The disk's floor** (`tracks/floor.ts`). Before the folder is made, the close adds up the `lstat` sizes of what it would copy and asks a reader of free space, passed in, about `<repo>/.temp/closed`; the default climbs to the nearest folder that is there and answers `statfs`'s available blocks. When the free space less the copy is under the floor, it refuses with both numbers in MB and what to do. A reader that throws or answers nothing lets the close go on. The order of a close is now: the worktree made removable, the keep (survey, floor, copy), tally's landing checkout removed, the worktree removed with `git worktree remove`, the branch deleted. The keep leaves the landing checkout out of its survey and its copy, as the earlier order did. A landing checkout that cannot be removed discards the kept copy, since the worktree is still whole; a worktree removal that fails never does, and its error goes on with where the kept copy is. Nothing but the owner's mode bits of folders under the worktree changes before a floor refusal.
- **The track's own notes folder** (`.temp/<track>`) is read through a symbolic link, as in 0.9.3, so a link to a folder inside the worktree keeps that folder's files; every other entry is judged without following links. The keep copies its entries in the order of their paths.
- **The idle close remembers a failure** (`tracks/idle.ts`, `idle-failed.ts`, `state/rest.ts`). A failure of the close itself is kept in the track's rest file in the service's state as `failed: { firstAt, lastAt, tries, firstError, lastError }`. The watcher's pass tries again only when the wait after the latest failure is over, and not after the sixth. The reader the idle close already tells (the parent track when the config lists it, otherwise main) is told at the first failure, with the error and the time of the next try, and at the sixth, that tally has stopped and that `track_close` closes it once the cause is gone. While the record stands, each pass gives the repository's problem: the track, the tries, the first error, the latest where it differs, and the next try or that there is none; since each pass gives it, the watcher's one-hour hold never drops it. A close that succeeds and a cycle's close empty the rest file as before; a session's end, and an expiry, drop `failed` as they stamp the end, which starts the idle time again. `track_close` never reads it. Not remembered, and a problem as before: an error before the close (a ledger that cannot be read), a cycle close being finished elsewhere, and a failure after which the track is no longer open. When the state file itself cannot be written, a failure is not remembered either, and the pass runs again on the next tick; it writes nothing, since the floor and the removability check refuse before anything is copied. A failure record stands while a pass returns early for another reason (uncommitted files in the worktree, a new task not landed), and its "tries again at" is not true until that reason is gone.
- **Inside a cycle's close and a phase's close** the floor and the removability check apply as they do to `track_close`. A cycle's close that a track refuses says which track stopped it, with the track's own refusal and the tracks it closed before that, which stay closed, and that `cycle_close` closes the cycle when called again once the cause is gone; a phase's close lists such a track in `tracksLeft` and closes the phase. They are not among `cycle_list`'s blockers.
- **A new problem reaches the service's output once** (`server/src/watcher.ts`). When a watcher's problem text changes, it writes one line to stderr, `tally: a problem in <repository>: <text>`, or `tally: <repository> has no problem now` when it has none, each at most 500 characters. The same text on the next pass writes nothing. The hub gives each watcher its repository's name, for a repository that cannot be read at all.
- **The refusal for a listed track** goes on: an operator session takes it out of the config's tracks with `repo_configure`, moves what it wants kept from the worktree's `.temp/` to the repository's `.temp/closed/`, and removes the worktree and the merged branch with git.

### 27.3 The board redraws (Part B)

- **The fingerprint** stamps every file directly in the records folder and in its context folder (`ledger.json` and `phases.json` among them), beside the evidence, manual and state files as before. Where records wait uncommitted, a record file already shows as modified, and a confirm, an answer, a note or a review rewrote it without changing its line in `git status`; now the stamp moves and the next pass sends a snapshot. Looked for and not stamped: the state file `trials.json`, whose problems are bound to time and whose trials move a worktree, and the `questions.md` files a repository with no `questions.json` is read from, which are tracked documents.
- **The row answers at once** (`web/src/components/ToConfirm.tsx`). After a mark that went through, the row says "Confirmed" or "Marked not yours" with its buttons off; each row's mark holds from the list shown when its answer came until the next list, so two marks on their way at once both hold. A mark on its way holds back its own row only. A row already marked not yours offers only Confirm, and an answer that the mark was already there (`already`) leaves the row's buttons as they were.
- **A second mark changes nothing** (`records/decision-record.ts`). Confirming a decision already confirmed, or disputing one already disputed, answers `{ decision, commit: null, already: true }` with the decision as it stands, writes no file and makes no commit; `changeDecisions` writes nothing when its change hands back the file it was given. A confirm after a dispute, and a dispute after a confirm, change it as before.

### 27.4 What was measured

- **The keep's cost.** On a scratch tree of 7,612 files of 1 KiB, 50 to a folder, the number of files in the first report's kept copy, the keep (survey, floor and filtered copy) took 857 to 898 ms in three runs against 661 to 666 ms for 0.9.3's plain `cp` of the same tree: each entry is read with `lstat` twice, once to survey and once in the copy's filter.
- **Node's copy** (24.22): with no filter it throws `ERR_FS_CP_FIFO_PIPE` on a pipe and keeps what it copied before; with the filter it skips the pipe and keeps a dangling link as a link, at the top of the copy too; `git worktree remove` removes a worktree whose ignored `.temp/` holds pipes.
- **The suite:** 2,349 tests passed and one gated check in 330 files (2,301 in 323 before). Tests that make a pipe are skipped where `mkfifo` is missing, and tests that rely on an unreadable file or a read-only folder are skipped when run as root; each says so in its name.

### 27.5 The surface

- **MCP tools:** 81 (80 where the service runs no command), unchanged; the four fingerprints of `server/tests/surface.test.ts` hold.
- **Answers:** `track_close` gains `skipped` and `leftOut`; the operator's confirm and dispute routes gain `already`.
- **Stored:** the service's rest file of a track gains `failed`; an older build reads it and drops the field when it writes.
- **Code:** a track's, a phase's and a cycle's close, the idle close and the watcher take the disk's options (`freeSpace`, `makeWritable`), which only tests pass.

### 27.6 Left out

- A breaker on the number of kept folders, and closing a track the config lists: as the plan's section 9.
- The names of `skipped` and `leftOut` in `track_close`'s description, which change the tool list (0.10.0).
- Tests elsewhere that close a track with notes use the real reader of free space, so on a disk with less than 1 GiB free they would be refused; the new tests pass a reader.
- The keep's refusals as blockers in `cycle_list` (27.2).

### 27.7 The fix round (0.9.5)

The planner's review of 0.9.4, with an independent reader, ran the suite, the private driver, a real watcher on real timers, the floor inside the image on in-memory filesystems and the board in a real browser, and found one thing of weight, one of middling weight, three small ones and two tests missing:

- **A read-only folder in a track's notes lost a note from both places.** `cp` copies a folder's mode, so a folder of mode 555 under the worktree's `.temp/` came into the kept copy as 555. `git worktree remove` failed on it after it had deleted the rest of the tree, the discard of the kept copy then deleted the same notes there and failed on the copied folder, and a note was in neither place; 0.9.3 did the same. A copy that failed after such a folder was copied left the partial copy, and the discard's error replaced the copy's. Now the worktree is made removable before anything is copied, the kept copy's folders are made writable, a discard makes them writable first, and a failed worktree removal never discards the kept copy (27.2).
- **A cycle's close refused at a track** said only the track's own sentence, which ended "then close the track again". It now says which track stopped it, which tracks it had closed, and that `cycle_close` can be called again; a second call, once the cause is gone, closes the cycle.
- **Three small things:** "Not mine" on a row already marked not yours turned the row's buttons off for good, since nothing changed and no snapshot came; a mark that ended last could wipe another row's "Confirmed" when a snapshot came between them; and 0.9.4 kept the track's own notes folder as a link when it was one, which dangled once the worktree was gone. Each is fixed as 27.2 and 27.3 say.
- **Two tests the review found missing,** that a session's end starts the idle time again for a track whose close failed, and that a mark that did not go through gives its row the buttons back, were added; both held, and each was seen failing on a mutation of the code it guards.

What was measured, on scratch trees of this machine with Node 24.22:

- **The removability walk** went over about 5,360 folders (5,000 of them under `node_modules`) in 152 to 170 ms in three runs. It reads each folder once and changes only those its owner cannot read, write or search.
- **The keep** of 7,612 files of 1 KiB took 1,064 to 1,176 ms against 778 to 804 ms for 0.9.3's plain `cp` in the same runs, on a busier machine than 27.4's. The keep now also makes the kept copy's folders writable after it copies.
- **A real watcher at 100 ms ticks** closed a track whose notes held pipes and a temporary folder on its first passes, keeping the notes alone and writing no line, and closed one whose notes held a folder of mode 555, keeping every file.

## 28. Who lands, an agent file that can read and write, a lock that waits, a repository's own summary lines, a close that leaves nothing waiting, and the first trim of the tool list (0.10.0), with its fix round (0.10.1, built 2026-11-26)

Built from Parts C, D and E of the plan of 2026-11-26 (`docs/plans/2026-11-26-0941-idle-close-board-roles-trim-plan.md`), its second release, and then from the fix round that followed the planner's review (28.9). 0.10.0 was not released by itself: the parts and the fix round ship together as 0.10.1. It answers the four items the second tracked repository's review of 0.9.3 left open, two of which kept that repository off the role addresses, and the count of calls 0.9.1 began: the most called tool was refused 19 times in 20, and twenty tools were never called. The tool list changes on purpose, in four ways only: seven tools leave it, `lock_acquire` gains `wait`, `track_close`'s description names `skipped` and `leftOut`, and no description names a removed tool. No stored record changes meaning; the config gains two optional keys, the count of calls one optional field, the service's state one file.

### 28.1 The decisions

1. **Who lands is a setting of the repository,** `roles.builder.lands`, true when absent: one repository's builders land, another's coordinator lands after a review.
2. **The role is known only at a role's address.** A builder's `land_start` is refused only where `roles.builder.lands` is false and the call came in at a builder's address; at the whole-list address it works as before, which is how the coordinator lands.
3. **An agent file's allow-list holds the client's own tools,** since the operator's client reads its `tools:` line as the whole list: a reviewer's holds none that writes a file.
4. **`lock_acquire` may wait, as `land_wait` does,** for at most 30 seconds.
5. **A repository's own summary lines are regular expressions in its config,** checked when the config is written and applied line by line.
6. **The trim removes the seven tools that were never called and have another door,** and the limit of the whole list comes back from 80,000 to 77,000 characters where commands run. The thirteen others never called stay (28.5).
7. **The version is 0.10.1.**

### 28.2 The role addresses (Part C)

- **Who lands (C.1).** The config takes `roles.builder.lands` (`buildersLand`, `core/src/schema/config.ts`). The work order answers `lands` and, when it is false, `landing`: "The coordinator lands this track after review, so the builder's work ends at its hand-off." Step 5 of the builder's protocol reads for both kinds of repository, since the service-wide builder address sends it before any repository is known: "Unless the work order says lands: false, land_start, then land_wait; with lands: false, go to step 6." At a builder's address, `land_start` in such a repository is refused before anything is queued, with that sentence and what to do (`handoff_write`, then `session_close`). The refusal is made by address: it guides a builder registered at a builder's address and is not a wall, since a session at the whole-list address, or the command line on the host, lands as before. `GET /api/r/<name>/roles/<role>` answers the role for that repository: its own address (`/r/<name>/mcp/<role>`), the protocol, `lands` for a builder, and an agent file and `allowedTools` that leave out `land_start`, `land_wait` and `land_cancel` where its builders do not land; `tools` stays the set the address serves. `GET /api/roles/<role>` stays the answer for no repository in particular.
- **The agent file can read and write (C.2).** Its `tools:` line holds `Read, Write, Edit, Bash, Grep, Glob` for a builder and `Read, Grep, Glob, Bash` for a reviewer, before the role's tally tools, and the answer names them in `clientTools`, so a caller with another client knows what to replace.
- **The builder's list gains `lock_acquire` and `lock_release` (C.3).** Track sessions called them 413 times in the count, at the whole-list address.

### 28.3 Small items (Part D)

- **A lock that waits (D.1, `core/src/state/locks.ts`).** `lock_acquire` takes `wait`, whole seconds from 0 to 30. A call for a lock another session holds tries again every 250 ms until the lock is free or the time is up, and then answers as before: the lock, or the refusal that names the holder. An unknown name is refused at once. Each try takes the locks file's lock for itself only, so a release is written meanwhile. The wait takes nothing for a session that ended while it waited, and nothing once its call's signal is aborted. **The stop ends it** as it ends a call on 2026-07-28: when the stop's grace is over, closing the SDK's handler aborts such a call's signal, and the handler now also closes the transport of each older-revision call still in flight (`mcp/src/endpoint.ts`), which aborts its signal too; without that, a waited call on 2025-11-25 went on in the process after the stop and took the lock once it was free. A hand-over aborts nothing, so a call in flight there is still answered. A tool that does not watch its signal (`land_wait` among them) runs on as before.
- **The latest refusal (D.2).** Each tool's row in the count gains `lastRefused: { at, text }`, the first 200 characters of the latest refusal; `tally usage --json` and `GET /api/usage` carry it, the table and the Overview do not. The text is the refusal as tally answered it, with one change: a session id, which a writing tool takes as its authority, is kept as `<session>` (`mcp/src/refusal.ts`), and the cut comes after. So a held lock's refusal is kept as "'evidence' is held by a (session <session>, track data) since …: B2 measurements", with the lock's name and the holder's note: the one exception to 23.4's rule that the count keeps no argument of a call. It is read only by the operator. A call the schema refused has its own count and sets nothing.
- **A repository's own summary lines (D.3).** The config takes `commands.totals`, at most eight entries, each with `failed` and optionally `passed` and `ignored`: a regular expression of at most 200 characters with exactly one group, which captures the number. The schema refuses one that does not compile or has another number of groups. They are applied to each line of a run's output after the three built-in forms, a capture that is not a whole number is passed over, and what they count is added up: for `evidence_record`'s log, `evidence_run`, the runner's results and `tally import evidence`. A `red` whose output shows a failure such a pattern counts stays `red`; without the config it is filed `other`, as before. Since 0.10.1 (28.9) the patterns pass over a line longer than 2,000 characters (`MOST_OWN_LINE`) and get 500 ms for one output (`OWN_TOTALS_MS`), all lines and patterns together, by `node:vm`'s time limit; when it runs out they count nothing, the summary is the built-in forms', and the run's `notice` and `note` say "the config's commands.totals patterns were stopped after 500 ms on this output and counted nothing". Only the time limit is caught.
- **A close after a records commit (D.4, `core/src/records/log-after.ts`).** A session that called `records_commit`, `phase_close` or `cycle_close` with success is marked in the service's state (`committed.json`, pruned to open sessions when a mark is added). When it closes with nothing waiting but lines of the activity log, its close commits those lines alone, under the landing lock and outside a landing's turn, as `records: activity log, closed after a records commit`; where the close's answer had `recordsCommit: null` it names that commit, and `records` says so. With any other record waiting, the close commits nothing, as before.
- **`track_close`'s description** names `skipped` and `leftOut`, which 0.9.4 put in its answer. Its other sentences say the same in fewer words, so that the ten descriptions that were longest in 0.6.1 stay under 5,700 characters together.

### 28.4 The trim (Part E)

- **Removed from the list:** `docs_list`, `docs_read` and `docs_search` (a session has the files in its own worktree; the board's Docs page and its API stay), `buildlog_render` (`tally buildlog render`, and the board), `checks_get` (`tally checks get`, and the record's file), `question_edit` (`tally question edit`), and `evidence_run` where the service runs no command, where it only repeated the runner line `session_open` already gives; it stays listed where commands run. One rule says what a place lists (`isListed`): `land_run` and `evidence_run` are listed only where commands run.
- **What goes:** each tool's registration, its entry in the tool table, its parameters' texts and its MCP tests. **What stays:** the core functions (`listDocs`, `readDoc`, `searchDocs`, `renderBuildlog`, `readChecks`, `editQuestion`, `runnerInstead`), the command-line verbs and the board's routes, with their tests.
- **A call to a removed tool** is the SDK's own error for an unknown tool, `-32602 Tool <name> not found`, on both revisions; tally adds no pointer to the other door.
- **No sentence an agent reads names a removed tool:** the descriptions, the server's instructions, the role protocols and lists, the briefs and the work order, refusals, `GUIDE.md`, `README.md` and `RULES.md`. Two words were looked at and left: the README's line for Phase 3, which now says its document tools left the list in 0.10.0, and `question_edit` as the activity log's verb for `tally question edit`, a stored record's word.

### 28.5 Never called and kept

| Tools | Why they stay |
|---|---|
| `context_put`, `context_retire` | The only way to write what `context_pack`, the briefs and `covering` read. |
| `phase_close` | It ends a phase and, where records wait for the phase, commits them. The phase open during the count had not ended. |
| `milestone_remove`, `milestone_deliver` | Asked for by the fifth review; repairs to a plan, rare by nature. |
| `evidence_manual`, `trial_start`, `trial_end` | The second repository's review of 2026-11-21 says its next cycle will use them. Judge them after that cycle. |
| `covering` | Named in both role protocols, which nobody had run. Judge it once a role address is in use. |
| `rulebook_get`, `rulebook_adopt`, `rule_tailor`, `project_set` | Used when a repository is set up or its rules change. They have no command-line verb, so removing them means writing four. The next candidates. |

### 28.6 What was measured

| The list | 0.9.5 | 0.10.0 | Its limit |
|---|---|---|---|
| Whole, where commands run | 81 tools, 79,623 characters | 75 tools, 76,437 characters | 77,000 (80,000 before) |
| Whole, where none runs | 80 tools, 78,313 characters | 73 tools, 73,741 characters | |
| The builder's | 25 tools, 25,647 characters | 27 tools, 26,867 characters | 30,000 |
| The reviewer's | 15 tools, 18,094 characters | 15 tools, 18,094 characters | 22,000 |

The builder's and the reviewer's lists are the same where no command runs. On the way: C.3 took the builder's list to 26,599; D.1 added 268 characters to the whole list and the builder's; the trim took 3,454 from the whole list where commands run and 4,840 where none runs. The plan expected about 76,400 and 73,600.

**The suite:** 2,392 tests passed and one gated check in 346 files (2,349 in 330 before). Each part's tests were seen failing on their assertions first, or against a control that put back the behaviour they guard.

### 28.7 The surface

- **MCP tools:** 75 (73 where the service runs no command). Removed: the seven of 28.4. The fingerprints of `server/tests/surface.test.ts` moved with C.3 (the builder's two), D.1 (the whole list, the builder's and the list where no command runs), `track_close`'s description (the whole list in both places) and the trim (the whole list in both places).
- **Parameters added:** `lock_acquire.wait`.
- **Answers that gain a field:** the work order (`lands`, `landing`), the role answers (`clientTools`, and `lands` for one repository's builder), the count's rows (`lastRefused`); `session_close`'s `recordsCommit` may name the log's commit where it was null.
- **Stored:** the config's `roles.builder.lands` and `commands.totals`; the count's `lastRefused`; the service's state gains `committed.json`. **Going back:** 0.9.5 reads a config that has the two keys and ignores them, so its builders land and a red its patterns count is filed `other`; its `repo_configure` writes the file it read with the change merged in, so it keeps them, but its `tally import board` writes the config through its schema (`cli/src/commands/import.ts`) and drops them, and so does any host build older than 0.10.0 that writes the config that way. It reads a count file with `lastRefused` and keeps the field when it writes, leaving it as it was. It ignores `committed.json`; a mark left there is pruned at the next mark and dropped at a close.
- **HTTP:** `GET /api/r/<name>/roles/<role>`.
- **What changes for a caller:** a call to one of the seven is `-32602`. A rule or script of a tracked repository that names one needs a look by that repository's own session. A client keeps the list it loaded and sees the new one at its next connection.

### 28.8 Left out

- A pointer from a removed tool's name to its other door, closing a track the config lists, a prompt to retire old decisions still in force, and a runner on the host that takes a landing's script: as the plan's section 9.
- The other tools track sessions called outside the builder's list (`context_pack`, `task_land`, `buildlog_append`, `task_plan`, `note_list`): whether a builder plans, or records a landing by hand, is the operator's choice of what a builder is.
- Merging near neighbours (`milestone_deliver` into `milestone_edit`, `context_retire` into `context_put`), which would change calls that work.
- A role's own refusal for a tool outside its set: the SDK answers it (26.1).

### 28.9 The fix round (0.10.1)

The planner's review of 0.10.0, with an independent reader, ran the suite and the driver, the image's list against 0.9.5's, a scratch service with real sockets and a copy of the first tracked repository's call script, and found two things of weight, two of middling weight and three small ones:

- **A repository's pattern could hold the service.** The `commands.totals` patterns ran on the service's event loop with no bound, so one repository's config and one log could stop every repository's calls. Now a line longer than 2,000 characters is passed over by them, and they get 500 ms for one output inside `node:vm`'s time limit; when it runs out they count nothing and the run says so (28.3). The cargo form gains a word boundary before its first number, since it was itself quadratic on a long line of digits; a number it counts already had to stand as a word.
- **A client that gave up did not end its wait on the 2025 revisions.** In JSON mode the SDK's older transport does not watch the request, so a bare waited `lock_acquire` whose client gave up took the lock later, held for a session that never had an answer. Now a POST's abort closes its transport while the call is answered, which aborts the handler's signal, as the stop does for a call it gave up on. A call that has answered, and a `GET` stream, are untouched.
- **A lock could be held for a session that had closed.** A waiter whose session was being closed could write its lock between `endSession`'s release of the session's locks and its close of the session (15 times in 15 with a 1 ms poll), and nothing freed it. Now `acquireLock` reads the open sessions inside the locks file's lock and refuses a session that is not open, `endSession` closes the session before it releases its locks, and every reader and writer of the locks file counts only the locks of open sessions. So no interleaving leaves a lock for a closed session, and a crash between the close and the release leaves locks that are held by nobody and dropped at the next acquire or release.
- **The kept refusal is the refusal.** 0.10.0 replaced every string the call gave by its parameter's name wherever it stood as a word, so a one-letter argument changed ordinary words. `lastRefused.text` is now the refusal as tally answered it, with only its session ids kept as `<session>` (23.4, 28.3).
- **Small:** a failure after a close's line is written says what failed (the mark was not written, the log's lines were not committed, the waiting records were not committed) and no longer skips the last session's flush, and a cycle's close whose mark fails still logs its line; 28.2 says the refusal of a builder's landing is made by address; 28.7 names what `tally import board` of 0.9.5 drops; one blank line too many.

What was measured, on this machine with Node 24.22, before (the planner's, on a scratch service at 0.10.0) and after (the built 0.10.1, the patterns alone):

| Pattern | The log's line | 0.10.0: `evidence_record` took, and `/api/health` meanwhile | 0.10.1: the patterns took |
|---|---|---|---|
| `^(?:a+)+(\d+)$` | 26 a's and `!` | 0.38 s; 0.26 s | 502 ms, stopped |
| the same | 29 a's and `!` | 2.91 s; 2.75 s | 501 ms, stopped |
| the same | 45 a's and `!` | over an hour, by its doubling | 502 ms, stopped |
| `(\d+) failed` | one line of 60,000 digits | 2.14 s; held | 1 ms, `failed: 3` from the line after it |
| the same | one line of 120,000 digits | 8.45 s; held | 1 ms |
| the same | one line of 200,000 digits | 25 s on the suite's run of `summarize` | 2 ms |

A run whose patterns are stopped holds the event loop for about half a second, once. Three ordinary patterns over 200,000 short lines took 91 ms. The cargo form alone, before its word boundary, took 114 ms on 20,000 digits, 1,020 ms on 60,000 and 11,555 ms on 200,000.

In the built image, through the private end-to-end driver: with the runaway pattern configured, a run whose log holds 45 a's and `!` was recorded in 0.5 s with the notice, and the server's next call answered in 0.07 s. **The suite:** 2,412 tests passed and one gated check in 350 files (2,392 in 346 at 0.10.0). The four fingerprints of the tool lists hold.


## 29. A track's paths that hold, a review that closes another task's findings, one rule for kept files, and refusals that say more (0.11.0), with its fix round (0.11.1, built 2026-12-11)

Built from the plan of 2026-12-10 (`docs/plans/2026-12-10-2250-track-paths-reviews-kept-files-plan.md`), Parts A to E in that order, by one builder. It answers the first tracked repository's review of 2026-12-03 (eight findings and an addendum, after a week of five to ten tracks a day on 0.9.5) and a builder's report of 2026-12-08: a track whose paths ended in a slash refused every file it named, and the same commit landed when no file was named, so the guard that keeps a builder in its lane neither held nor let correct work through. The tool list changes in three ways only: `review_record` gains `clears`, `buildlog_append` gains `amend` and its `title` and `date` become optional, and the parameter texts of a log, a report and an attachment say the one rule of Part C. No stored record changes meaning; a review gains two optional fields (`clears`, and with the fix round `clearedBy`) and the service's state one file. The fix round that followed the planner's review is 29.10; 0.11.0 was not released by itself: the parts and the fix round ship together as 0.11.1.

### 29.1 The decisions

1. **The guard covers what a landing brings,** not only the files it names: a commit on the branch outside the track's paths refuses the landing. This refuses work that lands under 0.10.1.
2. **A review clears another task's findings by naming them** (`clears` on a `land` review), not by a field on the fix task: the reviewer who read the fix says the findings are closed, and one review can clear several.
3. **A short task id is not accepted.** The refusal names the planned tasks and the one that begins as asked; a write to a task is made with its whole id.
4. **No idle limit of its own for an operator session.** The refusal says the session expired, and when.
5. **A build log section is added to, never replaced.**
6. **A track's paths are folders and files.** A pattern is refused where a track is opened or widened.
7. **The version is 0.11.0.**

### 29.2 A track's paths (Part A)

- **One reading (A.1).** `normalPath` (`core/src/land/paths.ts`) gives a path's normal form: no surrounding spaces, no leading `./`, no trailing `/`; `.` and `./` give the empty form, which names the worktree and covers every file; repeated slashes collapse (since 0.11.1). It is the only place that strips, and it is for a declared path (a track's, a check's, the records folder's): `isUnder` compares a declared path's normal form with a file's name exactly as git gives it, and a file named in `files` loses a leading `./` and nothing else (since 0.11.1; 0.11.0 trimmed the file's name too, so a folder whose name began with a space passed). Everything that asks whether a file is under a track's paths goes through it: the landing guard, `matchesPath` for `commands.checks` (which still reads `*` and `**`), a child's paths against its parent's (`assertWithinParent`), `track_edit`'s check of what it already holds and `declared`, and `ledger_check` for one track (A.5). A stored path with a slash works as it stands: no record is rewritten. The records folder's own test (`ledger/owed.ts`) uses `isUnder` too, and with a records folder in its normal form, as the default is, it answers as before.
- **Stored in normal form (A.2).** `track_open` stores normal forms, once each, as `track_edit` already did, a child's inherited paths included. Both check a declared path after trimming it (an absolute path or one with `..` leaves the worktree), and refuse a path holding `*` ("a track's paths are folders and files, not patterns; name the folder: …") and one whose normal form is empty ("'.' names the whole worktree; leave paths out for a track that may land any file"). Tracks listed in the config are read the same way and left as written.
- **What the landing brings (A.3).** `checkTrackPaths` (`core/src/land/checks.ts`) takes the files a landing names and the files its branch holds that main does not, and refuses when either has a file outside the paths. It runs in three places: in `joinQueue`, so no ticket is made; at a ticket's turn in `prepare`, on every file of the rebased range, after `refuseRecordChanges` and before any check or script, where it ends the ticket as failed, undoes the landing's own commit and leaves main where it was; and in `landTrack` (`land_run`, `tally land`), inside the landing lock and before any test. At the join and in `landTrack`'s early check a committed file counts only when the landing would bring a change to it: it is in the three-dot diff from main and a commit of `git log --right-only --cherry-pick --no-merges main...<branch>` touches it (`branchBrings`, since 0.11.1), so a branch that cherry-picked a commit of main, one that carries another track's commits after that track landed with new hashes, and a change made and undone on the branch refuse nothing; the operator-checkout check still reads the whole three-dot list. `landTrack` also checks the files of `main..tip` once it has committed the named files (before any test in the clean-checkout mode; after the tests in the worktree mode, where the tests run before the commit), undoes its commit as a failed test does, and fast-forwards that tip and nothing later. The command line's landing through the service joins the queue, so it is covered. A branch that merged or rebased onto a newer main brings only its own changes, so main's new files never refuse it. A records file is refused at the turn by `refuseRecordChanges` first, and so is reported once. A track with no paths, or with paths stored as an empty list, lands any file; before, an empty list refused every named file while `track_edit` already read it as no limit.
- **The refusal (A.4)** names the files named in `files` and the files already committed on the branch apart, at most twenty of each and how many more, and ends with the way out: "data lands only web, and this landing brings files outside them: named in files: …; already committed on track/data: …; track_edit with addPaths widens a track, which an operator session or a session of its parent track does", and, where committed files are refused before a rebase, "; if main already holds those changes, rebase the branch onto main" (since 0.11.1). Each file is named as git has it.

### 29.3 A review that closes another task's findings (Part B)

- **`clears` (B.1).** `review_record` takes up to ten review ids, only with the verdict `land`; each must be in the repository's current reviews, block (`fix` or `stop`), and be its task's newest review. They are checked inside the reviews file's lock, as `follows` is (`core/src/records/clears.ts`); a review cannot name itself or one not yet recorded. Since 0.11.1 each named review needs the right to write its task's track, as writing that task's records does: an operator session, a session of that track or of its parent track; in 0.11.0 any track's session could clear another track's task through a review of its own. A review that is already cleared is refused ("review-1 is already cleared by review-3").
- **The state (B.2).** `reviewStateOf` stays the one place that decides. A task whose newest review blocks is `clear` when a later `land` review names that review in `clears`, and the state carries `clearedBy`; a newer blocking review of the same task opens it again. Since 0.11.1 the cleared review carries the clearing: in the same locked update that records the `land` review, each named review gains `clearedBy`, and `reviewStateOf` reads a newest review that blocks and carries `clearedBy` as clear; `clears` stays on the clearing review as what it said. So a cycle's close, which archives reviews by milestone, keeps the state whichever milestone goes first (in 0.11.0 the state was found from the clearing review, and a close that archived it opened the cleared task again). A clearing stands when the clearing task is later reviewed `fix`: a finding that came back is recorded as a new blocking review of the task it is in. So `review_list` with `state`, the tasks that still need a review (`needingReview`), a landing's note, `ledger_check`'s gaps, the board's notes, and the phase and cycle blockers follow; each passes the whole reviews file. `review_list` shows `clearedBy` on a review that another one cleared, as a field of that review, and `context_pack` at the task level names it beside the review. No reader in the server, the board or the command line decided a task's state from its newest verdict by itself.
- **Refusals (B.3):** an id no review has names the reviews that block now; a review that does not block has nothing to clear; one that is not its task's newest names the newest; `clears` with another verdict: only `land` clears; a review a closed cycle holds says its task is archived; `follows` that names another task's review keeps the task's own reviews in its sentence and says to give it in `clears` on a land review.
- **The answer (B.4)** names what was cleared: `cleared: [{review, milestone, task}]`.

### 29.4 One rule for a kept file (Part C)

`keptPlaces` (`core/src/records/kept-file.ts`) holds the rule for a run's log (`evidence_record`), a review's report and a manual check's attachment: the session's worktree and the `.temp/` folder of the repository's main checkout. Before, a log was taken from the worktree or `.temp/tally/logs` and its refusal named only the worktree, a report from the worktree or `.temp/`, and an attachment from `.temp/` alone. A file outside both is refused in one sentence that names both places with their paths; a relative path that does not exist names the same two. A link that leaves both is refused as before. The parameter texts of `logPath`, `report` and `attachments` say the same.

### 29.5 Small items (Part D)

- **A task that is not planned (D.1).** `notPlanned` and `taskIn` (`core/src/ledger/items.ts`) answer every lookup of a task by its id; the twelve places that said "'<id>' is not planned in <milestone>" name the milestone's tasks, at most twenty, and when exactly one of them begins with what was asked, say so first: "'5' is not planned in M2; did you mean '5 the fix'? Its tasks: …". The deferred parts' and a direct landing's own words follow the sentence as before, and a landing that plans a new task with its track plans it as before. A runner result refused for such a task is told to its track again only when its reason changes, not when the milestone's tasks do (`withoutTaskList`), and a reason written by 0.10.1 reads as the same.
- **An ended session is told why (D.2).** The service keeps, per repository in its state (`ended.json`), the newest 200 sessions that ended: the id, the agent, the track, when, and whether it was closed or expired as idle, with the idle minutes (`core/src/state/ended.ts`). `endSession` is the one way a session ends: `session_close`, `session_open`'s own undo, the board's close, `track_close` with `endSessions` (closed) and the idle expiry (expired, with its minutes); a cycle's close ends no session. `getSession` and the lookup across the list read the file only when an id is not open, and answer "session <id> (<agent> on <track>) expired at <time> after 241 idle minutes; open a new one with session_open" or "… was closed at <time>; …"; an id never seen, or a file that cannot be read, is answered as before. Nothing of it is in the snapshot or a `GET` answer, and the kept refusal in the count of calls masks the id in the new sentence as in every other. A failure to keep the ending fails no close: `session_close` answers it in `problem`.
- **The instructions name the parameter (D.3).** The service's instructions at `/mcp` and at a repository's address, and the first step of both role protocols, say to give `worktree`, the absolute path of the folder you work in. The hint for a wrong key covers `folder`, `path`, `dir` and `directory` as it covered `cwd`.
- **The next free decision id (D.4).** Where a group's ids are not all `DEC-<n>`, the refusal names the next free id of each form the group uses, a prefix and a trailing number with a zero-padded width kept, counted across every group as `DEC-<n>` is: "…so give the id; the next free are API-10, WEB-16" (`core/src/records/decision-ids.ts`).
- **Citing a rule (D.5).** A rule is a context entry, and `rule-6` was already citeable: a test now holds that it is cited and that the work order quotes it word for word. An unknown id that is a kind and a number in another spelling (`rule 6`, `Rule6`, `dec_3`) is answered with its form, and the refusal says a task cites "a decision, a rule or another context entry, a question, a note or a review".

### 29.6 A build log section can grow (Part E)

`buildlog_append` takes `amend: true` (`core/src/records/buildlog-amend.ts`): it adds to the milestone's section in that group the commits it does not have, `markdown` and `built` as a new paragraph each, and the rows of `verified`, `decided`, `corrected` and `open` after the section's; `title` and `date` may be left out, and one that is given replaces the section's. The stored shape does not change, and an amended section renders as a log that imports back as it is. With no section to amend it is refused saying to leave `amend` out; a second section without `amend` is refused with "give amend: true to add to it"; a new section without a title or a date, and an amend that adds nothing, are refused; a milestone of a closed cycle is refused as before. The command line's `tally buildlog append` takes `--amend`, with which only `--group` and `--milestone` are needed.

### 29.7 What was measured

| The list | 0.10.1 | 0.11.0 | Its limit |
|---|---|---|---|
| Whole, where commands run | 75 tools, 76,437 characters | 75 tools, 76,764 characters | 77,000 |
| Whole, where none runs | 73 tools, 73,741 characters | 73 tools, 74,068 characters | |
| The builder's | 27 tools, 26,867 characters | 27 tools, 26,877 characters | 30,000 |
| The reviewer's | 15 tools, 18,094 characters | 15 tools, 18,252 characters | 22,000 |

On the way: `clears` added 144 characters to the whole list, the reviewer's and the list where none runs; the three parameter texts of Part C 24 to the whole list, 10 to the builder's and 14 to the reviewer's; `amend` with its optional title and date 159 to the whole list and the list where none runs. A sentence naming the path guard in `land_start`'s description was tried and taken out: it took the ten descriptions that were longest in 0.6.1 past their 5,700 characters. The protocols are 1,201 (builder) and 887 (reviewer) characters, within 1,500.

**The suite:** 2,488 tests passed and one gated check in 360 files (2,412 in 350 at 0.10.1). Each part's tests were seen failing on their assertions first, or, for a control, passing before and after. In the built image the private end-to-end driver passed 148 steps (141 at 0.10.1): among them a track opened with `src/` lands a named file under it and is stored as `src`, a commit on its branch outside its paths refuses a landing with no files and names the file, a `land` review with `clears` leaves no task open in `review_list`, `evidence_record` from a lane's session takes a log under the main checkout's `.temp/ci/`, a call on a closed session is told it was closed, and an amended build log section holds the added commit once.

### 29.8 The surface

- **MCP tools:** 75 (73 where the service runs no command), none added or removed. The fingerprints of `server/tests/surface.test.ts` moved with `clears` (the whole list, the reviewer's, the list where none runs), with the parameter texts of Part C (all four) and with `amend` (the whole list and the list where none runs).
- **Parameters added:** `review_record.clears`, `buildlog_append.amend`; `buildlog_append.title` and `.date` are optional.
- **Answers that gain a field:** `review_record` (`cleared`), `review_list` (`clearedBy`, stored on a cleared review since 0.11.1), `session_close` (`problem`, when its ending could not be kept or the list of endings was started again), `track_close` (`unchecked`, since 0.11.1, when the free space where its notes are kept could not be read).
- **Refusals that say more:** the landing guard, a task not planned, a session that ended, a kept file, a decision id, a cited id, a build log section, `follows` of another task's review.
- **Stored:** a review's `clears`, and a cleared review's `clearedBy` (0.11.1). The service's state gains `ended.json` (outside git). **Going back,** checked against the code of 0.10.1 (`e6fb926`) and 0.9.5 (`e16f86f`): both read reviews with a loose schema and write the file through it, so they keep `clears` and `clearedBy` and read neither, and show such a task as open, as before; they read a normal-form path as any other, and a path with a slash as before; they never read `ended.json`, and a call on an ended session is told it is unknown; an amended section is an ordinary section to them (its `built` is a string with a paragraph in it), and their `buildlog_append` refuses a second section as before. A runner result refused under 0.11.0 and taken again by 0.10.1 is told once more, since 0.10.1 compares the problem's whole text.
- **The command line:** `tally buildlog append --amend`. The first tracked repository's commands are unchanged.
- **What changes for a caller:** a landing that passes under 0.10.1 is refused where its branch holds a commit outside its track's paths, at `land_start`, at its turn or in `land_run`, with the way out in the refusal; tracks open at the upgrade are covered too. `track_open` and `track_edit` refuse a pattern and `.`. A task open only because its fix landed as another task stays open until a `land` review names its review in `clears`.

### 29.9 Left out

- A short task id accepted as the whole one, an idle limit of its own for an operator session, replacing a build log section, patterns in a track's paths, and a `fixes` field on a task: as the plan's section 9.
- Why `context_pack` is refused once in three: the running service kept no reason before 0.10.0.
- The service's other instructions and descriptions that say "the folder you work in" beside `worktree` (the one-repository server's, `session_open`'s): they name the parameter already.

### 29.10 The fix round (0.11.1)

The planner's review of 0.11.0, with an independent reader, ran the suite and the driver, the image's list against 0.10.1's, and live probes of all five parts on a scratch service, and found one thing of weight, three of middling weight and seven small ones:

- **A file's name is compared as git gives it.** `isUnder` ran the normal form over a file's name too, and the normal form trims, so a commit adding `" web/evil.ts"` (a top folder whose name begins with a space) counted as under `web` and landed by every path, and a commit of `" docs/records/x.json"` passed `ledger_check` as records only. Now the normal form is for a declared path alone, a file's name from git is compared as it is, a file named in `files` loses a leading `./` and nothing else, and the refusal names each file as git has it (29.2).
- **The join refuses only what the turn would refuse.** The join and `landTrack`'s early check read the three-dot diff alone, so a branch that cherry-picked a commit of main, or carried another track's commits after that track landed with new hashes, was told it brought a file it did not bring, with the wrong way out. Now a committed file counts only when a commit of the branch's own, not one main holds as the same patch, touches it and the three-dot diff still has it; the refusal adds that a branch whose changes main already holds is rebased onto main; and `landTrack` checks what it fast-forwards (29.2).
- **A clearing survives a cycle's close.** The cleared review carries `clearedBy`, so the state no longer depends on the clearing review being in the same file (29.3); 29.9's item on a closed cycle's view is cured. 0.11.0 stored a clearing only as `clears` on the clearing review; 0.11.1 and later read `clearedBy` on the cleared review and nothing else. 0.11.0 was never in a service, so no record needs carrying over.
- **Clearing takes the right to write the cleared task's track** (29.3).
- **Said, with a test:** a clearing stands when the clearing task is later reviewed `fix` (29.3).
- **Small:** an empty list of paths means no paths for `ledger_check`, the work order's area and `track_open`; a declared path is checked after trimming and repeated slashes collapse; an amend that gives only a title or a date equal to the section's adds nothing and is refused; a list of ended sessions that cannot be read is started again with the ending at hand and says so once, and the idle expiry passes a close's problem to the watcher; `context_pack` names a cleared review's `clearedBy`, and the gap a blocking review leaves names both ways to close it (a follow-up review of the same task, or `clears` on the land review of the task that fixed it); "after 1 idle minute"; and a free space that cannot be read where a track's notes are kept is said in `track_close`'s answer (`unchecked`), the idle close's note and its problem line, where before the keep went ahead without a word.

Not changed, though the reader named them: the suffix `withoutTaskList` strips, a log read from anywhere under the main checkout's `.temp/`, the unbounded read of a log, the gap between checking a kept file's real path and reading it, an imported build log whose `built` becomes Markdown, and the instant between a close and its kept ending, all as before this release.

What was measured: the tool list did not change in this round (75 tools and 76,764 characters where commands run, 73 and 74,068 where none runs, the builder's 26,877, the reviewer's 18,252; the four fingerprints hold). **The suite:** 2,514 tests passed and one gated check in 368 files (2,488 in 360 at 0.11.0). Each item's tests were seen failing on their assertions first, or, for a control, passing before and after. In the built image the private end-to-end driver passed 151 steps (148 at 0.11.0): among them a commit on a lane under a folder whose name begins with a space is refused and named as git has it, a lane that cherry-picked a commit of main outside its paths joins the queue and lands its own commits with main holding that commit once, and a lane's session clearing another track's task's review is refused while an operator session's is accepted and the cleared review carries `clearedBy`.

## 30. The second trim of the tool list (0.12.0), with its fix round (0.12.1, built 2026-12-11)

Built from section 11 of the plan of 2026-12-10, added on 2026-12-11 when the operator asked for a trim by the count of calls and left the choice of what goes to the planner. The count, read from the running service that day: 5,794 calls in the 19 days from 2026-11-21, 62 of the 73 tools that 0.11.0 lists where no command runs called, 11 never (10,729 characters of the list). The tool list changes in three ways only: `checks_set` leaves it, `milestone_deliver` leaves it and `milestone_edit` gains `delivers` in its place, and `milestone_edit`'s description says so. No stored record changes.

### 30.1 The rule

A tool leaves the list when another door that is in use does the same thing, or when it folds into a tool that stays. A tool that is the only door to something a repository was promised stays, called or not: a wrong removal stops a session's work until the next release, and a wrong keep costs one entry in a list that the clients in use load on demand. The whole list's limit comes down from 77,000 to 75,000 characters where commands run (`MOST_TOOLS_LIST`, `mcp/tests/meta.test.ts`); it is lowered by the planner and never raised.

### 30.2 What goes, and where it is done now

- **`checks_set`.** One call in 19 days, and the largest entry in the list (2,476 characters). `tally checks set --file <record.json>` writes the same record through the same function (`setChecks`), with the same refusal when the record's fingerprint is not what `tally checks fingerprint` prints for main; it is the door the first tracked repository's scripts use. Its registration, its entry in the tool table, its parameter text and the MCP tool's tests are gone; `setChecks`, the verb, `checks_fingerprint` and their tests stay.
- **`milestone_deliver`.** Never called. `milestone_edit` takes `delivers` (`core/src/ledger/milestone-edit.ts`): the shape `milestone_add` takes, `[{ id, what, paths? }]`, added to the milestone through the same check (`distinctDeliverables`), so an id the milestone already has is refused in the same words; `drop` and `delivers` in one call are both applied, an id in both is refused, a built milestone is refused as before, and an edit that gives nothing names `delivers` among what it takes. The answer says what was added ("M2: delivers 2 more: json, xml"). It is an operator session's, as `milestone_deliver` was, so no session loses the verb. The refusal for a cover a milestone does not deliver (`ledger/details.ts`) and the guide name `milestone_edit`. The activity log records the write under `milestone_edit`, as it records every tool by its name; a `milestone_deliver` line of an older log reads as any other. The core function `deliver` stays, as 0.10.0 kept the core functions of the tools it removed.
- **A call to either** is the SDK's own error for an unknown tool, `-32602 Tool <name> not found`, on both protocol revisions (`server/tests/removed-tools.test.ts`).
- **No sentence an agent reads names either:** the descriptions, the server's instructions, the role protocols and lists, the briefs, the work order and the refusals held none but the one in `ledger/details.ts`; `GUIDE.md` named both and names the doors that stay; `README.md` and `RULES.md` named neither. This design keeps them as history.

### 30.3 Never called, and kept

| Tools | Why they stay |
|---|---|
| `phase_close` | Phases are in use, and the one open has not ended. It is also what commits the records where they wait for the phase. |
| `rulebook_adopt`, `rule_tailor`, `project_set` | The only way to set a repository up or to change a rule, written on the operator's word and logged. Two listed repositories have not started. |
| `context_put`, `context_retire` | The only way to write what `context_pack`, the briefs and `covering` read; the reviewer's protocol names `context_put`. |
| `covering` | Named in both role protocols. The first tracked repository could not use a role address before 0.10.0, which the service did not run during the count. |
| `trial_start`, `trial_end` | The second tracked repository planned them for its next cycle, which has not run. |
| `milestone_remove` | The one repair for a milestone added by mistake. |

Called little, and kept: `checks_fingerprint` (4 calls) and `views_claude` (10) each have a command-line verb and were called over MCP this month, so a session's habit depends on them; `note_reply` (1), `context_get` (1), `task_unwait` (2), `deferred_list` (2), `cycle_close` (2) and `phase_add` (2) are each the only tool for what they do. The next candidates, if a harder cut is wanted: the trial pair once the second repository's cycle has run without them, and the three setup tools if they get a command-line verb that is logged as the tools are.

### 30.4 What was measured

| The list | 0.11.1 | 0.12.0 | Its limit |
|---|---|---|---|
| Whole, where commands run | 75 tools, 76,764 characters | 73 tools, 73,795 characters | 75,000 (77,000 before) |
| Whole, where none runs | 73 tools, 74,068 characters | 71 tools, 71,099 characters | |
| The builder's | 27 tools, 26,877 characters | 27 tools, 26,877 characters | 30,000 |
| The reviewer's | 15 tools, 18,252 characters | 15 tools, 18,252 characters | 22,000 |

The builder's and the reviewer's lists held neither tool and are the same where no command runs. On the way: `checks_set`'s removal took 2,476 characters from the whole list in both places; `milestone_deliver`'s removal with `milestone_edit`'s `delivers` and its longer description took 493 more.

**The suite:** 2,521 tests passed and one gated check in 369 files (2,514 in 368 at 0.11.1). Each item's tests were seen failing on their assertions first. In the built image the private end-to-end driver passed 153 steps (151 at 0.11.1): the container lists 71 tools and 71,099 characters, a call to `checks_set` or `milestone_deliver` is the protocol's error for an unknown tool, and `milestone_edit` with `delivers` adds a deliverable that `ledger_check` then lists as uncovered.

### 30.5 The surface

- **MCP tools:** 73 (71 where the service runs no command). Removed: `checks_set`, `milestone_deliver`. The fingerprints of `server/tests/surface.test.ts` moved with `checks_set`'s removal (the whole list in both places) and with `milestone_deliver`'s removal and `milestone_edit`'s `delivers` (the whole list in both places).
- **Parameters added:** `milestone_edit.delivers`.
- **Answers:** `milestone_edit`'s `message` names what it added.
- **Stored:** nothing new. **Going back:** 0.11.1 and older still list both tools; a config or a record written by either reads the same to 0.12.0, and what 0.12.0 writes reads the same to them (a deliverable added by `milestone_edit` is the same deliverable `milestone_deliver` adds).
- **The command line:** unchanged; `tally checks set` is the door for the code-check record.
- **What changes for a caller:** a session that calls `checks_set` or `milestone_deliver` after the upgrade gets the protocol's error for an unknown tool; `checks_set` was last called on 2026-11-23. A client keeps the list it loaded and sees the new one at its next connection.

### 30.6 The fix round (0.12.1)

The planner's runs of 0.11.1 and 0.12.0 were green (the suite, the driver's 153 steps, the image's list with exactly the two removals), and the independent reader's second pass over both found nothing of weight. 0.12.0 was not released by itself: it and this round ship together as 0.12.1. The round:

- **The direct landing's check has a test in both modes.** `assertLands` was held only in the worktree mode; a test now holds it with `commands.landing` configured, where a commit outside the paths made before the landing's own commit does not land and that commit is undone. Taken out of `landTested`, the call lets the commit land and the test fails.
- **`delivers` on a built milestone has a test,** which fails with the check taken out.
- **A check's pattern reads a file's name as git gives it.** `matchesPath` still compared a pattern with the file's name in its normal form, so `web/*` chose its check for a file under a folder named `" web"`. The name is now compared as given, as `isUnder` does since 0.11.1.
- **A landing's change to the records folder is found whatever the file is called.** Older than 0.11.0: `refuseRecordChanges` read git's names without `-z`, and git quotes a name with a non-ASCII byte, a quote or a newline, so `docs/records/é.json` passed it, and on a track with no paths such a file landed. It now reads the range with `filesChanged` (`-z`, no rename detection). The other readers of git's names that a landing or a records commit relies on read with `-z` too: the staged files a landing was not told about (so a staged `src/é.rs` named in `files` is no longer refused as unrelated), the working files of a verified landing, the count of a records commit, and the paths a close after a records commit waits on. Left as they are, since neither the guard nor the ledger relies on them: the conflict lists a failed rebase shows, `covering`'s files for a range, the work order's overlaps, the inbox's commits on main and the watcher's change stamp.
- **29.10 says** how a clearing was stored in 0.11.0 and is read since 0.11.1.

What was measured: the tool list did not change in this round (73 tools and 73,795 characters where commands run, 71 and 71,099 where none runs, the builder's 26,877, the reviewer's 18,252; the four fingerprints hold). **The suite:** 2,526 tests passed and one gated check in 370 files (2,521 in 369 at 0.12.0). In the built image the private end-to-end driver passed its 153 steps, expecting 0.12.1.

## 31. The fixes of the eighth review, and a landing in one command (0.13.0, built 2026-12-24), with its fix rounds (0.13.1 and 0.13.2, built 2026-12-24)

Built from section 4 of the plan of 2026-12-24 (`docs/plans/2026-12-24-1556-one-command-landing-task-trailers-build-line-plan.md`), Parts A to J in the order of its section 8 (A, C, H, E, G, I, D, F, J, then B), by one builder. It answers the first tracked repository's review of 0.12.1, its sub-agents' answers and its measurements: a landing failed more often on tally's own set-up than on the work (a folder the turn's script links and the worktree lacked, a turn missed while polling), `land_wait` was more than one call in four, and the records lost or invented things in small ways (a second landing replaced the first commit, a short task id made a new task, a closed stage read 0%). No tool is added or removed. The list changes in parameters (`add` on `task_land`, `land_start` and `land_run`, `move` on `task_plan`), in answers (`run` at `queued`, `running` on an `ahead` row, `handoff_write`'s, `board_get`'s `overlaps`, `track_open`'s `notice`) and in six descriptions (`land_start`, `land_wait`, `task_plan`, `handoff_write`, `board_get`, `decision_record`). One config key is new, `sessions.operatorIdleMinutes`, and nothing else stored in a repository's records.

### 31.1 The decisions

1. **A landing on a task the milestone does not have is refused at every door** unless the call gives `add` (Part D). It changes `tally task land` and `tally land` for a script that lands a task it never planned: that script adds `--add`.
2. **A landing links the main checkout's copy of a folder the worktree lacks** (Part A), and says so in its log.
3. **A stage's share counts the milestones closed cycles archived** (Part F); a repository that closed a cycle sees its stage figures rise to what they were before the close.
4. **The standing block lists unfinished milestones only,** and counts the rest in one line.
5. **`handoff_write` answers what it wrote,** not the hand-off.
6. **An operator session has an idle limit of its own** (Part J), optional.
7. **The waiting script needs nothing but `sh`:** the service writes the ticket's state, a beat and its end beside it, and the script makes no network call (Part B).
8. **The version is 0.13.0.**

### 31.2 A landing links what the worktree lacks (Part A)

One rule, `linkSource` (`core/land/checkout.ts`), decides where each `commands.landing.link` path comes from: the worktree's own copy, else the main checkout's, else nothing. `joinQueue` checks every path with it, so a landing that neither copy can serve is refused at `land_start` ("the landing links <path> for its checks, and neither the worktree nor the main checkout has one: install it in either, then land again") and no ticket is made; the command line's landing through the service joins the same way. The direct landing (`land_run`, `tally land` without the service) checks the same before anything is committed and links through the same function, writing "linked <path> from the main checkout: the worktree has none" to its log once. The turn's script (`land/land-script.ts`) follows the same rule in `sh`, with the main checkout's root beside the worktree, prints the line once per path in the turn's log, and says the same sentence if the folder went away after the join. A checkout with its own real copy is still not linked over.

### 31.3 A landing in one command (Part B)

- **The waiting script** (`land/wait-script.ts`), POSIX `sh` with `set -u`, is written for a ticket at `land_start` as `<worktree>/.temp/tally/landing/<ticket>.wait.sh`. Run once, it prints a line whenever the ticket's place changes (who is ahead and what the one at its turn is running), runs the turn's script with its output at the turn, runs it again when the turn is prepared again because main moved (a new script), and leaves a turn's script that says it is already running, or already ran, to whoever runs it: it takes nothing from that script's exit code. It ends as the service says, printing `landed at <head>: <n> commits` with the recording and any note (exit 0), the problem with the log's path (exit 1), or that the landing was cancelled (exit 2).
- **What it reads** (`land/ticket-files.ts`): beside it, `<ticket>.state` (the state, the turn's script, the line to print), `<ticket>.alive` (a beat: the tick's time) and `<ticket>.end` (the exit code, then the lines). `writeTicketFiles` writes them on each tick of the service's watcher and at `land_start`: for an active ticket its waiting script when missing, its state when it changed and its beat; for an ended ticket whose waiting script exists, its end once. Each file is written to a temporary name and renamed. The ticket is persisted before its end is written, so a service that stops between the two leaves the end to its next tick. A failure to write is never the queue's: it is held once among the watcher's problems and said once in its log, and a ticket whose worktree is gone is passed over. The files are under `.temp/`, which git ignores, so the fingerprint the board watches does not move with them.
- **It never waits for ever.** With no change of the beat for two minutes (five since 0.13.1, 31.9), it prints "the service has not moved ticket <id> for 2 minutes, so this script stops waiting; call land_wait with ticket <id> to see where it stands" and exits 3. The clock starts again after the turn's script returns.
- **What the one ahead is running.** An `ahead` row at its turn gains `running` (`land/running.ts`): "commit 2 of 5, check api, 6 min", from the turn's commits, the commits its script has finished (`<result>.tmp/commits` or the result's) and the last `-- check <name>` line in the tail of its log, or "its script has not started, <n> min" before its beat. `land_start`, `land_wait`, the board's queue rows (`landings()`, shown in the track's chip) and the waiting script's lines show it.
- **Where the queue moves by itself.** `ticketView` and `waitForTicket` take whether it does; the server package passes it (`QUEUE_MOVES`, through `mcpEndpoint` and `createTallyServer` to the land tools, and the command line's landing endpoint). There `run` is the waiting script at `queued` and at `turn`, once the script exists. The server over stdio has no tick and passes nothing, so `run` is the turn's script at `turn` only, as before. Polling `land_wait` and running `run` at `turn` work unchanged; so does `tally land`, whose loop, unchanged from 0.12.1, runs `run` at the turn and remembers it: with the waiting script it runs the checks and returns at the end, and a turn prepared again is the script's to run.
- **The words.** `land_start`'s description leads with the one command, `land_wait`'s says it is the polling way, the `land` brief carries the same sentence in `landing`, the builder's protocol says it at step 5, and a turn that was not started is answered "its turn timed out: the script was not started within 2 minutes; run the ticket's run when you join the queue, and it starts at the turn" (since 0.13.1 only where the queue moves by itself, 31.9).

### 31.4 The records (Parts C, D, F, G, I)

- **A second landing keeps the first commit (C).** `land()` (`ledger/ops.ts`), when the task is landed at another commit, moves that commit into `also` if the resolver it is given finds it on main ("its earlier commit <hash> is kept in also"), and drops it, naming it, if not ("…is not on main, so it is dropped"); a TallyError from the resolver means not on main, any other error is thrown and nothing is written. The same commit twice changes nothing, a commit is never both `commit` and in `also`, and `landedAt` stays the first landing's.
- **A task that is not planned is not invented (D.1).** `assertLandable` refuses a landing on a task the milestone does not have with the sentence other lookups give, ending "; give add: true to add it as a new task". It is checked in `land()` and, before anything is committed or queued, in `joinQueue` (`land_start`, and the command line's landing through the service), in `land_run`'s handler and in `tally land`'s direct landing. `add` (`--add` on the command line) adds the task under the landing's track; a milestone of several tracks still asks for `--track` when `task_land` adds without one. The stored ticket's target keeps `add` for its recording. A landing that names a milestone the ledger does not have was left to the recording, as in 0.12.1; since 0.13.1 it is refused at the join too (31.9).
- **A task can move (D.2).** `task_plan` with `move: true` moves each named task another track holds to the call's track, with everything it carries (`plan()`, which answers "…; moved <ids> to track <track>"). It is an operator session's; a task someone has claimed is refused, naming who (`assertMovable`, `ledger/moving.ts`, which reads the claims in the service's state). `tally task plan --move` does the same, checking claims.
- **Finished stages count (F).** `summarize` takes the archived milestones' stages and weights and counts each as finished; `archivedMilestones` (`cycles/archived.ts`) reads each closed cycle's own ledger and none for a closed cycle's view. The status (the board, `tally status`, Done, the web's phases), the standing block and `views_claude` read it; a cycle's ledger that cannot be read is a problem line. The standing block lists the milestones that are not finished (a milestone marked built is finished) and counts the rest: "41 finished milestones are not listed; the board's Done page has them."
- **A decision id belongs to the repository (G).** `decision_record` refuses a new decision whose id another group holds, in any letter case: "<id> is already a decision of <group>; the next free id is <n>", the next free id of the held id's form counted across every group. Replacing within the id's own group is unchanged, so ids already held twice stay readable. In 0.13.0 the command line's `decision add` and the board's were unchanged; since 0.13.1 they refuse the same (31.9).
- **`handoff_write` answers what it wrote (I):** `{ track, task?, at, lines, earlier, commit }`; `handoff_read` has the notes. The core's `writeHandoff` keeps its result.

### 31.5 Small items (Parts E, H, J)

- **`context_pack` reads the session's track (E).** A track-level call with a session and no `track` reads that session's track; an operator session on main is told "a track pack needs the track: this session is an operator's, on main; give track".
- **A renamed file (H).** `stageNamed` (`land/stage.ts`), used by the turn and by the direct landing, stages each named path that the worktree or the index holds, leaves a path that only the branch's head holds to the commit (a removal already staged), and refuses one that nothing holds by name. `git diff --check` and the paths guard still see every named path.
- **Overlaps on the board (J.1).** The status carries `overlaps`: the files two open tracks change, at most twenty with the tracks of each, and `total` (`boardOverlaps`); `board_get` answers it as a top-level key that `fields` selects or leaves out, `scope: "mine"` keeps the session's track's, and the board lists it at the top of its branches panel.
- **A track opened with no paths (J.2)** answers `notice`: "<track> has no paths, so it may land any file; track_edit with addPaths gives it paths".
- **An operator session's idle limit (J.3).** `sessions.operatorIdleMinutes` beside `sessions.idleMinutes` (`idleLimitOf`, `state/expire.ts`); without it an operator session ends after `idleMinutes`. The kept ending gains the limit that applied, and the sentence names it: "…after 241 idle minutes, past its limit of 240 (sessions.idleMinutes)".
- **A red that never reached a test (J.4)** does not reproduce: a test binary refusing an option, cargo refusing an argument, a vitest file that failed to load with no test and a vitest that failed to start give no failed count, and each is recorded as `other`. Tests now pin the four.

### 31.6 What was measured

| The list | 0.12.1 | 0.13.0 | Its limit |
|---|---|---|---|
| Whole, where commands run | 73 tools, 73,795 characters | 73 tools, 74,298 characters | 75,000 |
| Whole, where none runs | 71 tools, 71,099 characters | 71 tools, 71,527 characters | |
| The builder's | 27 tools, 26,877 characters | 27 tools, 27,030 characters | 30,000 |
| The reviewer's | 15 tools, 18,252 characters | 15 tools, 18,282 characters | 22,000 |

On the way, where commands run: `decision_record`'s description 40 characters; `handoff_write`'s 51; `add` on the three landing doors and `task_land`, `move` on `task_plan` and its description 385; `land_start`, `land_wait` and `board_get` 27 (land_start's description 28 shorter, saying the same; the ten descriptions held under 5,700 characters together went from 5,691 to 5,693). 503 of the 1,205 characters of room were spent.

**The suite:** 2,626 tests passed and one gated check in 396 files (2,526 in 370 at 0.12.1). Each part's tests were seen failing on their assertions first, or, for a control, passing before and after; the waiting script's tests run it with a real `sh` against a queue that ticks. In the built image the private end-to-end driver passed 165 steps (153 at 0.12.1), expecting 0.13.0: the container lists 71 tools and 71,527 characters; a land brief carries how to land; `track_open` with no paths answers its notice; `context_pack` at the track level with a session and no track answers that session's track; `handoff_write` answers its acknowledgement; `task_land` on an id that only begins a task's is refused naming it, and with `add` adds it; a second `task_land` keeps the first commit in `also`; a landing that names both sides of a `git mv` lands one commit that renames; a landing from a worktree without the linked folder passes against the main checkout's copy and its log says so; and, with the service's watcher ticking in the image and the landings joined through its HTTP handler, a ticket behind another is landed by its waiting script alone, run on the host with no `land_wait` call, both scripts exiting 0 and both tasks recorded.

### 31.7 The surface

- **MCP tools:** 73 (71 where the service runs no command), none added or removed. The fingerprints of `server/tests/surface.test.ts` moved with `decision_record`'s description (the whole list in both places), `handoff_write`'s (both, and the builder's), Part D's parameters and `task_plan`'s description (both, and the builder's), and Part B's descriptions with `board_get`'s (all four).
- **Parameters added:** `task_land.add`, `land_start.add`, `land_run.add` (where commands run), `task_plan.move`.
- **Answers:** `land_start`, `land_wait` and `land_cancel` answer `run` at `queued` where the queue moves by itself, and `running` on an `ahead` row at its turn; `handoff_write` answers its acknowledgement; `board_get` and the snapshot's status carry `overlaps`; `track_open` answers `notice` for a track with no paths; the land brief carries `landing`; `task_plan`'s message names what moved; `task_land`'s names an earlier commit kept or dropped.
- **Refusals:** a task not planned at every landing door, with the way to add it; a folder no copy can link; a named path nothing holds; a decision id another group holds; an operator session's track pack; a move by a track's session or of a claimed task.
- **Stored:** the config's `sessions.operatorIdleMinutes` (optional; `idleMinutes` stays required beside it). In the service's state, not the records: a ticket's target may hold `add`, and a kept ending `limitMinutes` and `limitKey`. In a worktree's `.temp/tally/landing/`: each ticket's waiting script, state, beat and end. **Going back,** read against 0.12.1's code: its config schema, ticket schema and endings schema are plain objects that drop a key they do not name, so it reads all three and ignores the new keys (an operator session then ends after `idleMinutes`, and a ticket joined with `add` is recorded the way 0.12.1 records any landing, adding the task); it never writes a beat, so a waiting script still running across a rollback stops after two minutes and says to call `land_wait`; it writes the standing block in its old form, and reads a moved task as any task of its new track.
- **The command line:** `tally task land --add`, `tally land --add` (direct and through the service, whose endpoint takes `add`), `tally task plan --move`. A host build of 0.12.1 sends no `add` and is refused on a task that is not planned; its `tally land` runs the waiting script at the turn and lands.
- **What changes for a caller:** a landing on a task that is not planned is refused unless it says `add`; a landing whose linked folder only the main checkout has passes; a repository that closed a cycle sees its stage figures rise; its `CLAUDE.md` block shortens at the next write; `handoff_write` answers a short acknowledgement; sessions can land with one background command, and the board shows what a landing at its turn is running and which files two tracks change.

### 31.8 Left out

Sections 5 and 6 of the plan (0.14.0 and 0.15.0): the `Task` trailer and what is recorded from it, built and waiting, `covering` with tasks, a track on a track, and the build line. The reviewer's protocol, which does not land, is unchanged; `task_land`'s and `track_open`'s descriptions are unchanged (their parameters and answers carry Parts C, D and J.2). A landing that names a milestone the ledger does not have is not refused at the join. `tally decision add` and the board's add still take an id another group holds.

### 31.9 The fix round (0.13.1)

The planner's verification of 0.13.0 (its own run of the suite, the driver on the image, the image's list against 0.12.1's, and a live run of the waiting script on a scratch service) found nothing high and five things to mend; an independent reader of the same range found seven more, each checked by the planner in the code. 0.13.0 was not released by itself: it and this round ship together as 0.13.1. The round:

- **The waiting script waits five minutes for a beat** (`QUIET_LIMIT_SECONDS` 300): a beat is written only by the watcher's tick and at `land_start`, and one busy tick could make a script give up on a ticket that was still queued. The turn's own two minutes to start are another limit and stay.
- **A landing that names a milestone the ledger does not have is refused at the join** (`assertLandable` calls `findMilestone`): at `land_start`, the command line's landing through the service, `land_run` and `tally land`'s direct landing, before anything is committed or queued, with the ledger's own sentence ("no milestone 'M9'; known: …"). A landing with no milestone and task is untouched.
- **A decision id another group holds is refused at every door:** one function, `heldByAnotherGroup` (`records/decision-ids.ts`), is called by `decision_record` and by `addDecision`, which `tally decision add` and the board's add call, inside the decisions file's lock. Replacing within a group is unchanged everywhere. `tally import` of decisions from documents is not checked: it takes what the documents hold.
- **The timed-out sentence says only what is true where it is said:** `advance` takes whether the queue moves by itself, as `ticketView` and `waitForTicket` do, and passes it to `settle`; the server over stdio says 0.12.1's sentence.
- **A landing's end waits for its recording:** `step()` persists a landed ticket under the landing lock and `recorded()` adds its recording after it, so a `writeTicketFiles` in between wrote an end without the recording, and a failed recording's sentence never reached the waiting script. A landed ticket with a target and commits and no recording gets no end until the recording is there, or for thirty seconds after it ended (a service that stopped in between).
- **The watcher's tick moves the queue and beats whatever its housekeeping did:** `finishPendingClose`, `takeResults`, `closeIdleSessions` and `closeIdleTracks` run apart; a throw from them other than a close in progress no longer skips `advance` (the tick still ends as failed with it), and `writeTicketFiles` runs on every tick, a close in progress included, after `advance` when it ran.
- **The board's line for a running turn follows the turn:** the fingerprint holds the running text of each ticket at its turn, so the snapshot is built again once a minute and at each commit and check.
- **A ticket-file problem is said again when it comes back:** the watcher keeps only what its last tick reported.
- **`run` is quoted when its path needs it** (`shellWord`), the waiting script's and the turn's; an ordinary path reads as before.
- **A landing that runs no check** (documentation on verified code) **is not refused for a folder it would link,** at the join or in the direct landing; an ordinary landing in the same place still is.
- **Small:** a linked folder under a file reads as not there (`ENOTDIR` as `ENOENT`), and any other failure to read it is a TallyError naming the path and the cause; `add` does not plant a second spelling of a planned task (an id that differs only by letter case or spaces at its ends is refused, naming the planned one); `board_get` with scope `mine` computes the overlaps once.
- **Two tests that failed under load,** both older than 0.13.0 and both racing in the test, not in the code: the lock test that closes a waiting session slept 100 ms and assumed the waiter's first attempt had come (under load it came after the close and was refused as "not open"), and attached its handler late (an unhandled rejection); it now waits for the waiter's first pause. The large board's test passed its 20 s while its own cost is about 3 s alone and grows with the load; it has 60 s. Five full runs of the whole suite at full parallelism were then all green, with no unhandled error.

Not taken, as the planner decided: a check of ids in an import of decisions, reading a named file literally where git reads a pattern, and the move of a landed task.

What was measured: the tool list did not change in this round (73 tools and 74,298 characters where commands run, 71 and 71,527 where none runs, the builder's 27,030, the reviewer's 18,282; the four fingerprints hold). **The suite:** 2,650 tests passed and one gated check in 406 files (2,626 in 396 at 0.13.0). Each item's tests were seen failing on their assertions first, or, for a control or a test made robust, passing before and after. In the built image the private end-to-end driver passed 166 steps (165 at 0.13.0), expecting 0.13.1: among them, a landing that names a milestone the ledger does not have is refused at `land_start` and nothing is committed.

### 31.10 The second fix round (0.13.2)

The planner looked at the board's two new elements of the branches panel in a browser, and neither held: under "CHANGED BY TWO TRACKS" a file's name was cut to one letter at every width, because its row reused `.file`, a grid of three columns whose first is 16 pixels wide for a status letter, with two children; and the landing's chip on a track's card ran past the card's edge at a window of 1024 with the repositories list open, since `.chip` does not wrap. Each entry of the list is now a line of its own (`shared-file`): the whole path, broken inside where it must and never cut (`shared-path`), with the tracks that change it beneath in the quieter colour (`shared-tracks`); the two landing chips carry `chip-wrap`, which lets them wrap onto a second line inside the card. The tests hold the structure, the classes and the stylesheet's rules (jsdom lays nothing out): the flaws were seen in a browser by the planner, not measured by a test, and the mended layout is the planner's to see in a browser, at 1024 and at 1600 pixels. Nothing else changed: the tool list and its four fingerprints are 0.13.1's.

## 32. Commits that name their task (0.14.0, built 2026-12-24)

Built from section 5 of the plan of 2026-12-24 (`docs/plans/2026-12-24-1556-one-command-landing-task-trailers-build-line-plan.md`), Parts K to N in that order, by one builder. It answers the rest of the first tracked repository's review of 0.12.1: most of its bookkeeping was recording, by hand and after the fact, commits that already said which task they were for (306 calls of `task_land` and 224 of `task_other` in the period); a task built on a lane read as not started until it landed; `covering` said which decisions apply to a file but not which work made it; and a lane stacked on another was stacked by hand. No tool is added or removed. The list changes in two parameters (`track_open.on`, `covering.full`), in answers (`ledger_check`'s `named`; `built` on a task's row and `builtCount` on a milestone's in `board_get` and the packs; `covering`'s `tasks`, `tasksTotal`, `tracks` and `whole`; `on` in `track_list` and `track_open`; `history` and `trailer` in the work order; `notice` at `land_start` for a track whose base is closed) and in three descriptions (`ledger_check`, `track_open`, `covering`). One key is new in a repository's records, `on` on a track.

### 32.1 The decisions

1. **A commit that names its task is recorded by the service itself,** with no call, from its tick (Part K). Where no service runs, no tick picks up the commits on `main`; a landing with no task through the queue is still recorded from its trailers by its own recording, wherever it runs (over stdio, or the command line through the queue).
2. **A commit is recorded whole or not at all.** One that names a planned task and a name the ledger lacks records nothing, and `named` lists it with each name's why, so the unknown name is never silent; `other` beside a task is the same.
3. **The key is read without regard to letter case,** as git reads it (`task:` and `TASK:` are `Task`); the value is matched whole, cut at its first colon by the one function the runner's `--task` and `covering`'s `task` use (`splitRef`), and `other` exactly.
4. **A landing that names its task keeps its commits for itself.** Its commits are its task's, as before; its own recording does not read their trailers. After a recording that fails, the tick reads them once the window has passed, which is why the trailer guard runs for every landing since 0.14.2 (32.10). A landing with no task records, at its end, the tasks its commits name, with the landing's `check: "tip"` and `under`.
5. **Built is read, never stored.** It shows on the board and in the counts and is left out of every share.
6. **`covering` cuts a decision's and an entry's text to one line** (the plan's decision 9), and `full: true` gives them whole; the cited records of a task stay whole, as the work order keeps them.
7. **`on` is not `parent`.** `parent` decides who may write a track and how wide its paths may be; `on` decides where its branch starts and that its landing waits for the base's.
8. **The version is 0.14.0;** with its fix round, 0.14.1 (32.9).

### 32.2 The trailer, and records made from it (Part K)

- **Read by git** (`ledger/trailers.ts`). `trailersOfCommits` is one `git log --no-walk=unsorted -z` over any number of commits with `%(trailers:key=Task,valueonly,unfold,separator=%x1e)` and the commit's date; `trailersOfRange` the same over a range; `messageNames` reads a message not yet committed with `git interpret-trailers --parse`, from a file under the state's landing folder that is removed after. A trailer is a line of the message's last paragraph, as git decides it; a subject alone is never one. `judgeNames` says what a commit's names come to: tasks, other, none, or left with why (`'5' is not planned in M2`, `no milestone 'M9'`, `'x' is not MILESTONE:TASK`, `it names other and a task`).
- **The pickup** (`land/pickup.ts`, `pickUpCommits`). It reads the commits `owedCommits` calls missing and their trailers in one git call, oldest first, and then, under the landing lock (ten tries, at most a few seconds) and only for that read, what is in flight: the commits of a ticket at its turn, of a landed ticket still awaiting its recording (the thirty seconds of 0.13.1, now for every landed ticket with commits) and, since 0.14.1, of a direct landing's mark (32.9); those it leaves out. In 0.14.0 the whole decision was made under the lock. A ticket that never records (a service that stopped between the landing and its recording) is picked up from its trailers after the window, without its `check: "tip"` and `under`, which only the ticket knew. `plansOf` gathers a task's commits under it, so a task named by several ends at the newest with the others in `also`, and takes at most 100 commits a pickup (`MOST_PICKED`; the rest wait for the next tick). With nothing to record it writes nothing: no ledger, no event, no records commit. It checks that the operator checkout is on the main branch only when it has something to record, and records through `recordUnseen` (`land/record.ts`): `land()` with no session, telling the tasks that waited and giving back the claim, inside the ledger's lock dropping any commit another record took meanwhile (a commit the pickup recorded itself still counts, so a commit that names two tasks lands both), writing nothing when none is left. `Task: other` is recorded as `task_other` records it, with the commit's subject as the note. Each record is one event in the activity log under the session `commits` (track main, agent `tally`, verb `task_land` or `task_other`, the target naming the task and its commits), where the config keeps context as records. The records go in as one commit (`records: from Task trailers: …`) through `commitRecords`, in whichever mode the repository has, and then, as a tool's write does, `flushWhenFree` when no session is open; while a landing has its turn the commit waits, and `main` does not move under the turn.
- **In the tick** (`server/src/watcher.ts`). The watcher runs the pickup after the queue has moved and beaten, in the same `finally`, so neither a housekeeping failure nor a throw from `advance` skips it, and it never throws: a failure is caught. A close in progress skips it, as it skips the queue. It runs on the first tick, then only when `refs/heads/<main>` differs from the head it last looked at (one `rev-parse` a tick), and, since 0.14.1, when the last pickup failed or left a commit and the ledger file has changed since (32.9). A pickup that fails, or records with a problem, is one line among the watcher's problems until a pickup next succeeds, and is tried again when `main` moves, when the ledger changes, or after five minutes (`PICKUP_PAUSE_MS`), never on the next tick; one cut at its 100 goes on at the next tick when it had no problem, and with one it waits as a failure does. The server over stdio and the command line have no tick and pick nothing up from `main`; a queue landing's own recording is not the tick's, and runs wherever the queue moves.
- **Two orders, one result.** A landing through the queue fast-forwards `main` and then records itself (`recordLanded`, `land/turn.ts`, exported); the pickup leaves such a ticket's commits alone until its recording is there, and if the recording came first, the commits are no longer missing. `land()` says nothing of an earlier commit that the landing itself gives in `also`, so a record that met the pickup's earlier record of the same commits ends with the same task and the same message. Tests hold both orders, a landing never recorded becoming the pickup's after thirty seconds, and a ticket at its turn keeping its commits. A direct landing (`land_run`, `tally land` without the service) records after its fast-forward and its landing lock; in 0.14.0 a pickup in between could record the same commits from their trailers first, and a trailer that named another task left that commit in both tasks. Since 0.14.1 such a landing marks its commits until it is recorded (32.9).
- **A landing with no task** is recorded by its own recording from its commits' trailers (`recordTicketCommits`), with the ticket's `check: "tip"` and `under`, which a bare pickup does not know. Its recording says what it recorded and what it left; when its commits name nothing it says nothing, as in 0.13.2, and the ticket is marked (`landed.fromTrailers`) so its end is not held back.
- **At the join** (`land/named-join.ts`). A landing with no milestone and task that checks its tip only, or gives `under`, joins only when every commit it would bring names a planned task: the branch's own commits ahead of `main` by the paths guard's rule (`--right-only --cherry-pick --no-merges main...<branch>`, one git log) and the new commit's message. Otherwise it is refused before anything is queued, naming each commit and why; one that brings no commit is refused too. `deferred` without a task stays refused, now saying that such a landing may hold several tasks. A landing with no task that checks each commit joins as before.
- **`named`** (`ledger/named.ts`). `ledger_check` answers `named: { total, shown }`, the newest ten missing commits that are left, each `{ commit, subject, names, why }`, read with one git call over the missing commits; its text says them in one line, and `tally ledger check` prints the same line after what is missing, its exit code still counting only what is missing. A commit that names planned tasks only is not in `named`: where the service runs it is recorded within a tick, and where none runs it stays in `missing` for `tally task land`.
- **Where a session learns it.** The land brief's `landing` gains one sentence and the work order `trailer`, both spelling the task's own line (`Task: M2:5 the fix`) when the brief holds one task; the builder's protocol says it at step 2 (1,404 characters of 1,500); the standing block gives every session one line. None of these is in the tool list.

### 32.3 Built, waiting (Part L)

`builtTasks` (`status/built.ts`) reads each open track's own commits ahead of `main` with their trailers (the join's reader, one git log a track, none where no track is open) and marks each task not landed that a commit names, with planned tasks only, as `{ commit, track, at }`, the newest by its commit's date. A commit `main` holds as the same change counts for nothing, and a closed track's branch is not read. `withBuilt` puts it on the task's row and counts it on the milestone's (`builtCount`, only when there is one, since a row's `built` is already the milestone's own mark). Its readers: the status (the board's snapshot, `board_get` in every scope and rows mode, `tally status` and its Markdown: `0 of 4 tasks in, 1 built`), the standing block (`3 of 25 tasks landed, 20 built`), and `context_pack` at the milestone and task levels (`built at <commit> on <track>, not landed`). The share is computed before it and does not count it. The board's snapshot is built when its fingerprint changes, and the fingerprint holds every ref, so a commit on a track's branch shows. On the board a built task is a line of its own in its milestone's notes (`built-task`: a `built` chip and `built-text`, which wraps and is never cut), and the count gains `count-built` beneath it; the board draws no task rows, so this line is the task's row there. A built task costs about 77 characters in `board_get` (the largest open board in use, about 20,000 of its 25,000 with ten tasks not landed, has the room); a board past its cut is cut as before.

### 32.4 `covering` answers why a file is as it is (Part M)

- **`tasks`** (`context/history.ts`): one `git --literal-pathspecs log` on `main`, of at most 300 commits that touched the files asked about (`MOST_COMMITS_READ`), the paths after `--` and read literally, so none reaches git as an option or a pattern (24.5 kept them from git altogether; they reach it now only that way). Each commit is mapped to its home by the ledger's own commits (a task's `commit` and `also`, and the commits recorded as other, by their first seven characters as `owedCommits` matches them), the current ledger first and then each closed cycle's: one row a task, at its newest commit, `{ task, commit, on, cites?, cycle? }`, and a commit recorded as other `{ other, commit, on }`; a commit with no record gives no row. Fifteen at most (`MOST_TASKS`), with `tasksTotal`, which counts the rows within the newest 300 commits that touched the files, not every commit ever. It covers history from before trailers. Since 0.14.1 a commit recorded on two tasks gives each its row.
- **`tracks`**: the open tracks whose branch or worktree changes any of the files, with those files, at most twenty a track and `more`, from `changedFiles` (`status/overlaps.ts`).
- **One line a record**: a decision's and an entry's text is cut at 160 characters, ending in `…`, and `whole` says once that `full: true` gives them whole.
- **In the work order**: a track with paths gets `history`, the eight newest rows for them, fitted after the rules and the cited records, so it is the first left out, whole rows, with `historyLeftOut: { count, read }`. A track with no paths gets none.

### 32.5 A track opened on another track (Part N)

`track_open` takes `on`, an open track (`tracks/open.ts`): the branch is made at that track's branch head instead of `main`'s, and the track stores `on` in `tracks.json`; the config's track schema names it too, so a track listed by hand may give it and the joined track carries it. An operator session opens one on any open track; a track's session on its own only, and what it opens is its child, as always, with its parent's paths unless it names narrower ones. With `parent` and `on` both, each does its own. `standsOn` (`tracks/on.ts`) decides whether the base has landed with the paths guard's rule, not `main..base`: while the base is open and has a commit `main` does not hold as the same change, a landing is refused at the join (`land_start`, the command line's landing through the service) and in the direct landing (`land_run`, `tally land`, inside the landing lock, before the guard): "<track> stands on <base>, which has not landed; land <base> first". A landing through the queue rebases, so the base's commits reach `main` under new hashes; then the track's branch still holds the old ones, which the guard's rule, the turn's rebase and the reading of the commits a track brings (the join's, built's) all pass over, so the track lands its own commits only. A test holds the whole path with real git: the base lands through the queue after `main` moved, then the track. A base whose landing changed a commit's patch (a conflict mended at the rebase) leaves its old commits on the track's branch as the track's own: the track's owner rebases it onto `main` by hand, or the base is closed. A base that is no longer open, closed with or without landing, holds nothing back, and `land_start` answers `notice`: "<track> stood on <base>, which is no longer open, so it lands as any track: every commit of its branch that main does not already hold lands with it". `track_list`, the board's track rows and a track's card (`stands-on`, "stands on <base>") show it.

### 32.6 What was measured

| The list | 0.13.2 | 0.14.0 | Its limit |
|---|---|---|---|
| Whole, where commands run | 73 tools, 74,298 characters | 73 tools, 74,703 characters | 75,000 |
| Whole, where none runs | 71 tools, 71,527 characters | 71 tools, 71,932 characters | |
| The builder's | 27 tools, 27,030 characters | 27 tools, 27,283 characters | 30,000 |
| The reviewer's | 15 tools, 18,282 characters | 15 tools, 18,535 characters | 22,000 |

On the way, where commands run: `ledger_check`'s description with `named`, and its words and `track_open`'s tightened so that the ten descriptions held under 5,700 characters stay there (5,693 before, 5,683 after), −10; `covering`'s description and `full`, +253, which the builder's and the reviewer's lists hold too; `track_open`'s `on` and its words, +162 (the ten descriptions 5,695). 405 of the 702 characters of room were spent.

**The suite:** 2,745 tests passed and one gated check in 425 files (2,654 in 406 at 0.13.2). Each part's tests were seen failing on their assertions first, or, for a control, passing before and after; where a test was written after its code (the pickup's exclusion, the watcher's tick and its test of a throwing pickup), it was seen failing with the code taken out or put back as 0.13.2 had it. In the built image the private end-to-end driver passed 176 steps (166 at 0.13.2), expecting 0.14.0: the container lists 71 tools and 71,932 characters; the service's first pickup, a watcher ticking in the image, over three missing commits that name nothing leaves the repository byte for byte; three commits on main naming two planned tasks are then recorded with no call, the task named twice at its newest commit with the older in `also`; `Task: other` is recorded with its subject; a commit naming a task the ledger lacks is left and listed in `named`; each record is one event under the session `commits`; a task named by a commit on an open track's branch reads built and is counted, and after a landing with no task it reads landed, recorded from its trailer; `covering` on a file answers the task that last touched it; and a track opened on another is refused at `land_start` while its base has not landed, and once the base has landed after `main` moved, lands its own commit only.

### 32.7 The surface

- **MCP tools:** 73 (71 where the service runs no command), none added or removed. The fingerprints of `server/tests/surface.test.ts` moved with `ledger_check`'s and `track_open`'s descriptions (the whole list in both places), with `covering`'s description and `full` (all four), and with `track_open`'s `on` (the whole list in both places).
- **Parameters added:** `track_open.on`, `covering.full`.
- **Answers:** `ledger_check` (`named`); `board_get` and the snapshot (`built` on a task's row, `builtCount` on a milestone's, `on` on a track's row); `context_pack` at the milestone and task levels (`built`); `covering` (`tasks`, `tasksTotal`, `tracks`, `whole`, and its texts cut to one line); `track_open` and `track_list` (`on`); `land_start` (`notice` for a track whose base is no longer open); the work order (`trailer`, `history`, `historyLeftOut`); the land brief's `landing` (one more sentence).
- **Refusals:** a landing with no task that checks its tip only or gives `under`, unless every commit names a planned task; `deferred` without a task says why; a landing whose base has not landed; `track_open` with `on` that is not an open track, or that a track's session gives for another track.
- **Stored:** a track's `on` (in `tracks.json`, and read from the config). A task recorded from a trailer is stored exactly as `task_land` stores one, and a commit from `Task: other` exactly as `task_other` stores one; the activity log gains the session `commits`. In the service's state, not the records: a ticket's `under` and `landed.fromTrailers`. **Going back,** read against 0.13.2's code: `tracks.json` is read with a loose schema and kept whole when 0.13.2 writes it, but 0.13.2 does not carry `on` into the joined config's tracks, so it neither starts a branch at a base nor holds a landing back, and its config schema drops a key it does not name, so a host build of 0.13.2 that rewrites `config.json` loses `on` on a track listed there; it reads the records the pickup writes as any landing's; its Done lists `commits` as an ended session; its ticket schema drops `under` and `fromTrailers`, and it records a landing with no task as before, leaving its commits missing; its standing block has no trailer line and no built count.
- **The command line:** `tally ledger check` prints `named`'s line; `tally status` and its Markdown say the built count. No verb is added; the command line has none for tracks or `covering`.
- **What changes for a caller:** commits on `main` that name a planned task are recorded without a call, from the service's first tick after the upgrade (a repository whose missing commits name nothing is left byte for byte); `covering`'s texts are one line unless `full`; a track opened `on` another waits for that track's landing; the standing block gains its trailer line at its next write.

### 32.8 Left out

Section 6 of the plan (0.15.0, the build line). The reviewer's protocol, which does not land, is unchanged. Recording commits on `main` from their trailers where no service runs (the plan's section 11). A landing with a task does not read its commits' trailers (32.1, decision 4).

### 32.9 The fix round (0.14.1)

The planner's review of 0.14.0 (its own run of the suite, the driver on the image, live probes on a scratch service, the board's new elements in a browser) and an independent reader found two things of weight and four of middling weight. 0.14.0 was not released by itself: it and this round ship together as 0.14.1. The round:

- **A landing with no task may not record what its track may not write** (F1). A trailer was a way round the write rule: seen live, track `engine`'s landing with no task, a commit of it naming a task of track `data`, landed that task and would have given back `data`'s claim, where `task_land` and `land_start` with that task are refused. `assertTrailersWritable` (`land/trailer-guard.ts`) takes the landing's track and every planned task its commits name: each must be one the track may write, by `mayWrite` with the track standing for the session (in 0.14.1 and 0.14.2 a task of no track, `-`, passed as anyone's; since 0.14.3 it is judged by `mayWrite` alone, 32.11). The refusal names the commit, the task and its track, and says that a task is landed by its own track's landing or an operator session, or to take the trailer out. It runs where the paths guard runs, in 0.14.1 for a landing with no target only, and since 0.14.2 for every landing (32.10): at the join over the branch's own commits and the new commit's message, at the turn over the rebased commits before the script is written (the turn fails and `main` does not move), and in the direct landing, early and over what it commits. The ledger is read only when a commit carries a name. The pickup of commits already on `main` is not guarded: no session stands behind it, a commit made straight on `main` is the operator's door, and, since 0.14.2, every landing's commits have passed the guard before they reach `main` (in 0.14.1 a landing with a target whose recording failed could still bring a trailer the tick then read).
- **The naming check holds at the turn too** (F2). A commit made after the join landed with the turn unnamed; the turn now applies the join's rule for a tip-only landing, or one with `under`, with no task, in the same place as F1. A landing with no task whose commits name tasks only in part says in its recording how many named none and that `ledger_check` lists them in `missing`; one none of whose commits names anything still says nothing.
- **A direct landing with a target is in flight until it is recorded** (F3). Recording inside the landing lock is not possible (telling the waiters posts a note, which commits records under the landing lock), so `landTrack`, told that its caller records a target (`withTarget`), writes a mark inside the lock after the fast-forward (`land/marker.ts`: a state file `direct-<id>.json` with the commits and the time), and `landAndRecord` (`land/direct-marker.ts`), which both callers use (`tally land`, `land_run`), lands, records the target and takes the mark away in a `finally`. The pickup's in-flight set holds the commits of every mark younger than a ticket's window; an older mark holds nothing back (the commits are then picked up from their trailers, as a stopped ticket's are) and is removed by the next landing that marks. A direct landing with no target marks nothing. A mark lives in the state folder of whoever lands: a host command line run without `TALLY_URL` beside the service keeps its marks where the service does not read them.
- **The pickup holds the landing lock only to read what is in flight** (F4). Reading the commits `main` owes and their trailers took 3.2 s for 400 missing commits, during which the queue's step found the lock busy. The order is what makes it safe: a commit seen missing was already on `main`, so its landing is either still in flight when the in-flight set is read under the lock, or already recorded, and `recordUnseen` and `recordOther` read the ledger again under its own lock and pass a commit another record took. A test puts a ticket's recording between the two reads. The names say it: `inFlightUnderLock`, `flyingAfterTheOwedRead`.
- **A pickup that failed or left something runs again when the ledger changes** (F5). The watcher keeps whether its last pickup left a commit and a stamp of the ledger file (its modification time and size); a run is due again when the last one failed or left something and the stamp differs, read only then. So a commit that names a task not yet planned is recorded on the tick after the task is planned, `main` not having moved, and the pickup's line goes on the tick after a broken ledger is mended. Two older tests of a broken ledger's own line keep a pickup that does nothing: a mend that lands between a tick's pickup and its snapshot gives one more line, which those tests would count.
- **Small:** `land_start`'s description says that with neither milestone nor task the commits' Task trailers record theirs (its words, `ledger_check`'s and `track_open`'s tightened to keep the ten descriptions under 5,700 characters: 5,698); a base whose commits cannot be read holds its track's landing back and says what could not be read; `covering` by `range` reads git's names with `-z`; a text cut to a length is never cut inside a character of two UTF-16 units (`cutWhole`, for `covering`'s one line and the pickup's event target); a commit recorded on two tasks gives each its row in `covering`; the pickup's records commit names the first three records and how many more, its body listing every one; the failed pickup's test counts ticks instead of sleeping, and the said-again test stops its watcher while it swaps a folder (the race was the test's).

What was measured: the tool list changed in three descriptions only (`land_start`, `ledger_check`, `track_open`, F6): 73 tools and 74,706 characters where commands run, 71 and 71,935 where none does, the builder's 27,313 (it holds `land_start`), the reviewer's 18,535; the ten descriptions held under 5,700 are 5,698; the fingerprints of the whole list in both places and of the builder's list moved with them. **The suite:** 2,767 tests passed and one gated check in 428 files (2,745 in 425 at 0.14.0). Each item's tests were seen failing on their assertions first, or, for an item whose code came in with an earlier one (the turn's naming check came with F1's guard) or a test made robust, with that code taken out. In the built image the private end-to-end driver passed 178 steps (176 at 0.14.0), expecting 0.14.1: among them, `land_start`'s description says what a landing with neither milestone nor task records, and a landing with no task whose commit names another track's task is refused at `land_start`, naming the commit, the task and its track, the task left planned.

### 32.10 The second fix round (0.14.2)

The planner's review of 0.14.1 (its own run of the suite, the driver on the image, live probes of F1, F2, F3 and F5) and a second independent reader found one hole in the guard, one wrong order and two small things. 0.14.1 was not released by itself: it and this round ship together as 0.14.2. The round:

- **The trailer guard runs for every landing** (G1). 0.14.1 skipped it for a landing with a target, whose own recording does not read the trailers; but a recording that fails ends the ticket `landed` with its text, and the tick's pickup, past the window, then records what the trailers name. The reader's probe: track `engine`'s landing with a target of track `data`, a commit naming another task of `data`; the landing landed, the recording failed ("may not write track data's records"), and the pickup recorded the named task. `assertTrailersWritable` now runs at the join, at the turn and in the direct landing whatever the target, so the rule is one sentence: a track's landing never brings a commit whose trailer names a task its track may not write. The naming check (every commit names a planned task) stays for a landing with no target that is tip-only or has `under`.
- **A target the session may not write is refused before the landing** (G2), as an unknown task is since 0.13.0: at the join (`land_start`) and in `land_run`, before anything is committed, queued or landed, the target's task, if the ledger has it, must be one the session may write (`assertTargetWritable`, the rule `recordTask` applies); a task being added with `add` is the session's own. The command line's landing, direct or through the service (`fromCommandLine` at `/cli/land`), has no session and is the operator's door, as before. Until 0.14.1 such a landing landed and then said that its recording failed.
- **The ledger's stamp is read before the pickup runs** (G3), in the success and the failure branch, so a task planned while the pickup runs brings one more run; a pickup that writes the ledger itself and leaves something runs once more, writing nothing, and rests.
- **A mark that cannot be written does not fail a landing that has landed** (G4): the direct landing goes on without it and says so in its log lines; the service's pickup may then record its commits from their trailers before its target is, as in 0.14.0.
- **The guard's edges.** A task whose track is closed is no track's to land: `mayWrite` finds a parent in the config's open tracks only, so no track's landing may bring it, not even its former parent's: the operator brings it, by a commit made straight on `main`, which the tick records from its trailer, or records it with `task_land`. A landing whose commits carry a trailer reads the ledger at the join, so a ledger that cannot be read refuses that landing where before it joined; one with no trailer reads nothing more. A base track the config still lists whose branch is gone holds its child back, with git's words in the refusal (F6.2).
- **`track_open`'s words.** Its description says "whose records it may write" where 0.14.0 said "whose tasks, evidence and hand-offs it may write": the rule, `mayWrite`, governs a child's tasks, claims, evidence, reviews, deferred parts and clearings alike, so the shorter phrase is the wider truth.

What was measured: the tool list did not change in this round (73 tools and 74,706 characters where commands run, 71 and 71,935 where none does, the builder's 27,313, the reviewer's 18,535; the ten descriptions held under 5,700 are 5,698; the four fingerprints hold). **The suite:** 2,777 tests passed and one gated check in 430 files (2,767 in 428 at 0.14.1). Each item's tests were seen failing on their assertions first (G4's by its throw after `main` moved), or, for a control, passing before and after; G1's whole path (a target of the track's own, the recording made to fail, then a pickup) ends with the other track's task landed on 0.14.1 and planned on 0.14.2. Two older tests that held the old behaviour were changed on purpose: a direct landing with `withTarget` no longer skips the guard, and `land_run` with another track's task as its target is refused rather than landed with a failed recording. In the built image the private end-to-end driver passed 181 steps (178 at 0.14.1), expecting 0.14.2: among them, a landing with a target of its own whose commit names another track's task is refused at `land_start`, a landing whose target is another track's task is refused at `land_start`, and the session's next `land_start` then takes its turn at once, nothing having been queued.

### 32.11 The third fix round (0.14.3)

The trailer guard passed a task whose track is `-`, the ledger's word for no owner, as anyone's, where every other door (`claimTask`, the evidence, the reviews, the deferred parts, `recordTask`, `assertTargetWritable`) refuses a track's session for it by `mayWrite`; a track's landing could so record by a trailer a task it could neither claim nor land as its target. The guard now applies `mayWrite` and nothing else: a name the ledger does not have still passes (no task owns it, and `named` lists it), and a task of no track refuses a track's landing, with or without a target, saying "a task of no track, which an operator session lands". What was measured: the tool list did not change (73 tools and 74,706 characters where commands run, 71 and 71,935 where none does, the builder's 27,313, the reviewer's 18,535; the four fingerprints hold); 2,778 tests passed and one gated check in 430 files, the new test seen failing on its assertion first; in the built image the private end-to-end driver passed its 181 steps, expecting 0.14.3.

## 33. A line for heavy commands, and the lock tools leaving (0.15.0, built 2026-12-25)

Built from section 6 of the plan of 2026-12-24 (`docs/plans/2026-12-24-1556-one-command-landing-task-trailers-build-line-plan.md`), Part O, by one builder. It answers the last of the first tracked repository's review of 0.12.1: a lock an agent had to take and release in separate calls was refused 376 times of 399 and then abandoned for a shell lock of the repository's own, named in 977 commands. A place in a line held for exactly one command's life is the shape that repository built for itself, and the line now lives in tally's own runner. Three tools leave the list (`lock_acquire`, `lock_release`, `lock_list`) and none is added; the list changes in four descriptions (`board_get`, `session_close`, `context_pack`, `repo_list`) and in answers (`lines` on `board_get` and the snapshot, `waited` on a run record, `note` on a `repo_list` row; the held locks go from `board_get`, `session_close`, the project and track packs and the snapshot). Two config keys were new in 0.15.0, `commands.lines` and `commands.landing.line`, and one field of a run record, `waited`; since its fix round, 0.15.1 (33.13), the landing's line is named by `landing` among a line's `kinds` and `commands.landing.line` is gone, so one config key is new.

### 33.1 The decisions

1. **Liveness is a beat, never a process id.** The service runs in a container and agents in sandboxes, each with its own process ids, so a holder that looks dead from next door may be alive. A run's ticket holds a beat, `<seconds since the epoch> <ticket>`, written every 5 seconds to a temporary name and renamed; a beat older than 30 seconds is quiet, and a quiet place is free. The process id is kept for a person to read.
2. **A place is taken by one `ln -s`, not by `mkdir`** (the plan said one `mkdir`). `places/<n>` is made as a symbolic link to `../tickets/<ticket>/beat`: symlink(2) is as atomic and exclusive as mkdir(2), and it names the holder and its beat in the same step, where a directory would be named first and filled after, so a holder killed between the two would hold its place with no beat for ever. The link's target is always a regular file, so `ln` never takes an existing place for a folder to create inside.
3. **Only the head of the line acts, and the order is a sequence.** A ticket's name is `<sequence>-<epoch>-<pid>`, the sequence one past the newest ticket's and zero-padded, so every waiter sorts the tickets alike and the oldest live one is the head. The order decides fairness only; that two runs never hold one place comes from the exclusive link alone.
4. **Freeing a quiet place renames it first.** The head renames the quiet place to `.seized-<its ticket>-<n>` (a rename has one winner), then reads what it renamed: quiet or dangling, it is dropped and its holder's ticket with it; fresh, it was a live holder another waiter had just placed, and it is linked back at its place, or at any free place. Giving back renames each place that reads as the run's own to `.back-<ticket>-<n>` and reads it again before removing it, linking back a place that turned out to be another's.
5. **One implementation, in shell.** `lineFunctions` (`land/line-shell.ts`) generates the protocol's functions, each callable alone under a real `sh`, with the beat, the quiet limit and the poll given as arguments; the runner and the turn's script embed them, and the two TypeScript callers run a generated wrapper (`land/line-wrap.ts`, `<line>/wrap.sh`) that embeds the same functions, takes a place, runs the command and gives the place back.
6. **The landing's kind word is `landing`.** It is no runner kind, so it cannot clash with one; since 0.15.1 a line names it among its `kinds` to hold the landing's checks (33.13).
7. **The held-lock surface goes with the tools** (the planner's decision): `board_get`, `session_close`, the project and track packs and the snapshot answer no held lock, the hub's repository summary counts none, and the board shows none. The state's `locks.json` is left on disk and unread, so going back finds it as it was.
8. **The config's `locks` key loses its default** (`["landing"]`) and is optional, so a config that has the key is known; it is read and not used, and `repo_list` says so on that repository's row.
9. **The version is 0.15.0.**

### 33.2 The config (O.1)

`commands.lines` (`schema/lines.ts`) holds at most eight lines, each `{ name, places, kinds }`: `name` a short word (lower-case letters, digits and `-`, not beginning with `-`, at most 24), since it becomes a folder under the main checkout's `.temp/tally/lines/` and a word in a script; `places` a whole number from 1 to 16 (`MOST_PLACES`); `kinds` at least one of the runner's kind words (`KINDS_AND_WORDS`, which moved to `schema/kinds.ts` so the config's schema can name them without a cycle; `records/evidence.ts` re-exports them). A kind in two lines, a line with no kind, two lines of one name and, in 0.15.0, a `commands.landing.line` that named no line are each refused when the config is read, naming what is wrong ("the kind green is in two lines, build and tests; a kind waits in one line"). Since 0.15.1 `kinds` takes `landing` too, and `commands.landing.line` is no key of the config (33.13). `repo_configure` takes both keys, as it takes any key the schema names.

### 33.3 The line's protocol (O.2)

The line is `<main checkout>/.temp/tally/lines/<name>/`, shared by every worktree: `tickets/<seq>-<epoch>-<pid>/` (made by an exclusive `mkdir`, holding `track`, `kind`, `argv` with NULs, `pid`, `joined`, `held` once placed, the beat, and `waits` while it waits) and `places/<n>`. A run joins (`line_join`), starts its beater (`line_beating`: a background loop that beats while `kill -0 $$` says its own shell lives), and then each round: asks the caller whether to go on (`line_still`), sweeps every quiet ticket but its own and every seized or given-back link whose seizer's ticket is gone (`line_sweep`), reads its position among the waiting tickets (`line_position`), and, at position 1, takes the first free place, freeing a quiet one by the rename of 33.1 (`line_try`, `line_free`, `line_seize`, `line_inspect`, `line_put`). It prints `tally: waiting for the build line, position 2; place 1 is api's green (cargo test), 6 min` when its position or a holder changes and not otherwise (`line_say`, with the minutes left out of what counts as a change); a long command is cut at 80 bytes, never inside a character (an `awk` in the C locale that drops a trailing partial UTF-8 sequence). It polls every 2 seconds. A waiter whose own ticket was swept (its beater stalled past the limit) joins again at the back. `line_end` kills the beater and gives back (`line_release`).

### 33.4 The runner (O.3)

`lineBlock` (`land/runner-line.ts`) bakes the lines into the runner as a `case` on the kind, every word quoted. A kind a line names joins that line after the arguments are checked and before `cwd`, `head`, `dirty`, `started` and the command's clock are read, so `seconds` stays the command's own; `waited` is the whole seconds from joining to taking the place. Traps are set only for such a run: `EXIT` gives the place back, and `INT`, `TERM` and `HUP` exit 130, 143 and 129 and so give it back. A `TERM` sent to the runner alone runs its trap when the command ends, so the place is held exactly as long as the command runs. A line that cannot be joined stops the run with exit 2, naming the folder. A kind no line names starts at once. With no line in the config the runner holds no line word and no trap and prints nothing new; in 0.15.0 it still wrote `waited` as 0, and since 0.15.1 only a run that joined a line writes it (33.13). A trial's runner (`trials/start.ts`) is the same runner. The runner is written when a session opens (and a trial's when it starts); in 0.15.0 a session open since before the line was configured ran past it until it opened again, and since 0.15.1 `repo_configure` writes the open sessions' runners again when it changes `commands` (33.13).

### 33.5 The landing's turn, the direct landing and `evidence_run` (O.5)

- **The turn's script** (`land/turn-line.ts`, embedded by `landScript` when a line holds the landing's checks: in 0.15.0 the one `commands.landing.line` named, since 0.15.1 the one whose `kinds` name `landing`) joins the line once, after its own `mkdir` guard and after its beater has started, as kind `landing` with the track's test command, and holds the place for the whole turn, its stop command included. `line_still` is `! cancelled && owns`, so `land_cancel` while it waits leaves the line, takes no place and ends the script with exit 3 ("this landing was cancelled at its turn while it waited for the build line, so nothing ran"), and a turn replaced while it waits does the same. A line it cannot join writes a failed result (exit 1, no commit), whose log names the folder.
- **What the service reads of it.** While it waits the script keeps `<result>.tmp/waiting` (`<since> <position>`, rewritten when the position or a holder changes); once placed, `<result>.tmp/waited`. `runningOf` answers `waits for the build line, position 2, 6 min`; the turn's limit (`stalled`, `land/turn.ts`) is `LIMIT_MS` of the turn's time less the time in the line (`lineWaitOfTurn`, `land/turn-wait.ts`), so a turn that waits forty minutes and runs thirty is not timed out, and a turn still waiting is timed out only by its beat (`STALL_MS`), which its beater keeps. A turn that waits holds the queue's turn, and the tickets behind it wait, as `ahead` says.
- **The direct landing** (`landTrack`) wraps its `runTests` (`linedTests`) when a line holds the landing's checks: each check it runs takes a place in the line as kind `landing` and gives it back, and a failure names the check's own command, not the wrapper. It holds the landing lock throughout, as before. In 0.15.0 naming the line made `commands.landing` present, which the direct landing reads as testing each commit in a clean checkout (`landTested`); since 0.15.1 the line is named in its `kinds` and the direct landing tests as it did before the line (33.13). The queue's turn always uses a clean checkout.
- **`evidence_run`** wraps a kind a line names: the wrapper's waiting lines are kept out of the run's log, the record gains `waited` and its `seconds` is the time less the wait (whole seconds, so it may be off by under a second), and a run whose wrapper never took a place is refused and recorded nowhere ("the build line could not be joined, so the command did not run and nothing is recorded"), as is one whose line folder cannot be written, naming it. A kind no line names runs as before, and its record has no `waited`.
- **What never waits:** the service's tick (the queue's step, the pickup, the results), `land_start`, and a kind no line names.

### 33.6 The run record (O.4)

`runRecordSchema` gains `waited`, optional whole seconds. `takeResults` reads the result's `waited` when the file is there and leaves it out when an older runner wrote none, and refuses a `waited` that is not whole seconds, naming it. `evidence_list` answers the record whole; the task pack's evidence line says ", after 125s in the line," and the Evidence page "waited 2 min 5 s in the line", each only when `waited` is above 0.

### 33.7 The board (O.6)

`readLines` (`land/line-view.ts`) reads each configured line: its numbered places (a seized or given-back link begins with a dot and is passed over; a place whose ticket is gone reads as free), each holder's track, kind, command (the argv joined, cut with `cutWhole` at 80), since (when it took the place), process id and whether its beat has gone quiet, and how many fresh tickets wait; a folder it cannot read gives the line a `problem` in place of the rest. `board_get` answers `lines` after `claims`, and the snapshot's live state carries it, each only for a repository whose config names a line, so a repository without one answers byte for byte as before. The service only reads the folder; it runs nothing and frees nothing. The watcher's fingerprint gains each place's number, ticket and live or quiet state and each fresh waiter, only where a line is named, so the board is built again when a place is taken or given back, a waiter comes or goes, or a holder goes quiet, and not on every beat. The web board shows the lines at the top of the branches panel (`Lines`, `components/Lines.tsx`): one box a line ("BUILD LINE", "2 of 2 places held, 3 waiting"), one row a held place ("place 1: api's green", the command whole, wrapping inside its column with `overflow-wrap: anywhere`, how long ago; the ticket and process id in its title; a quiet holder in the warning colour, ", its beat gone quiet"), each with classes of its own.

### 33.8 The trim (O.7)

The three tools leave every list, the builder's included (it held two of them), and a call to one is the protocol's "Tool <name> not found" on both revisions. `state/locks.ts` and its tests are removed, and the watcher no longer stamps `locks.json`. The count of calls keeps the three tools' past calls: they rank with `listed: false` and `chars: 0`, as any tool no longer listed, and are never among the tools never called, which counts the listed ones. `repo_list` carries `note: "its config's locks key is read and no longer used: the named locks left with 0.15.0; commands.lines names a build line"` on the row of a repository whose config has the key, on a service of many and a server of one.

### 33.9 The windows the line leaves

Each fails open: two runs share the line once, until one of them ends; nothing is lost and nothing is recorded wrongly.

- **A holder killed outright.** `KILL` cannot be caught. When only the runner's shell is killed, its command may go on, orphaned, while its beat goes quiet; after 30 seconds the next run takes the place.
- **A holder paused alone past the limit** (its container paused, its process stopped, or the virtual machine it runs in, with a kernel of its own, paused) while the waiters run on: they cannot tell it from a dead one, and its place is freed and taken; when it resumes, its command goes on, and its give-back finds no place of its own and removes its ticket only. In 0.15.0 the machine's sleep did the same, since a waiter judged a beat as soon as it woke; 0.15.1 held a waiter off for ten seconds of the clock after it woke or joined (33.13), which a second short pause could use up; 0.15.2 counted the waiter's on-time rounds (33.14), which a few jumps just under its late limit could still get past; and since 0.15.3 a beat is quiet only when this waiter has watched it stay the same through five of its own rounds (33.15), so a sleep that pauses holder and waiters together, however often, is no window.
- **The seize and put-back.** Between a seizer's rename of a place that turns out live and its put-back, the place is empty for a moment; a head that takes it then leaves the live holder with no place (it is linked at another free place when there is one). This needs a seizer acting on an observation made before another waiter freed and retook the place, which takes two waiters that disagree on who is the head (one sees the other's ticket quiet) or a head whose own check goes stale in the milliseconds before its rename.
- **The give-back.** A holder reads a place as its own, then renames it; if in between it was seized and retaken, it links the other's back, and if that fails because the place was taken a third time, one run has no place.
- **The clock.** Beats compare `date +%s` on one machine (the container shares the host's clock). A clock that steps forward past the limit makes every beat old at once, and since 0.15.3 takes no live holder's place, since a live beat changes within the waiter's own rounds (33.15). One that steps back costs the waiters one round since 0.15.4 (33.16); a holder that died before the step keeps its place until the clock passes its last beat again by the quiet limit, since a beat's age is read from the clock.
- **What a waiter has seen** stays while it waits: its seen file for a ticket since swept or ended is removed only with its own ticket, a line of about twenty bytes each (33.15).
- **A process id reused.** A beater beats while `kill -0 $$` finds its shell; a shell killed outright whose id another process takes within the beat keeps its place until that process ends.
- **Arrivals at one instant** get one sequence number and are ordered by epoch and process id, so neither is older; safety is unaffected.
- **A runner from before the line:** in 0.15.0 a session open since before the line was configured, and a trial started before it, ran past the line until the session opened again; since 0.15.1 `repo_configure` writes the open sessions' runners again, so only a config edited by hand, or a trial's runner, keeps the old lines (33.13).
- **A turn prepared again** because `main` moved joins the line at the back; **a turn behind a holder that never ends** waits until it is cancelled.
- **A line's places reduced** in the config: holders above the new count keep their places until they end.

### 33.10 What was measured

| The list | 0.14.3 | 0.15.0 | Its limit |
|---|---|---|---|
| Whole, where commands run | 73 tools, 74,706 characters | 70 tools, 73,170 characters | 75,000 |
| Whole, where none runs | 71 tools, 71,935 characters | 68 tools, 70,399 characters | |
| The builder's | 27 tools, 27,313 characters | 25 tools, 26,083 characters | 30,000 |
| The reviewer's | 15 tools, 18,535 characters | 15 tools, 18,525 characters | 22,000 |

On the way, where commands run: the three tools, −1,569; `session_close`'s description, −10 (all four lists hold it); `context_pack`'s, −7; `repo_list`'s, +50 (`note`); `board_get`'s, 0 ("The build's status" became "The status", paying for "build `lines`", so the ten descriptions held under 5,700 characters stay at 5,698). 1,830 characters of room are left under the whole list's limit where commands run; whether the limit comes down is the planner's to decide.

**The suite:** 2,832 tests passed and one gated check in 442 files (2,778 in 430 at 0.14.3). Each behaviour's test was seen failing on its assertion first, or, where the code came first (the protocol's functions, the runner's line, the turn's line, the board's view), with that code taken out or changed: the put-back taken out, freeing a quiet place taken out, liveness by `kill -0` on the recorded process id, the sweep taken out, the line said every round, a cut able to split a character, the give-back's two guards taken out, the runner never waiting, no `waited`, `waited` counted as 0, one place whatever the config says, every line in one folder (two lines then hold each other up), no traps, the turn never waiting, the limit counting the wait, `running` not saying it, the wait never asking whether to stop, the direct landing and `evidence_run` taking no place, the wrapper named in a failure, the wait counted in `seconds`, an empty `lines` where none is named, a quiet holder read as live, quiet waiters counted, the fingerprint holding the beat, a dangling place read as held. Each runs the line with a real `sh` and real processes, the beat and the limit shortened through the generator's arguments, and waits on a file or an event, never a fixed sleep before asserting that nothing happened. One older test that failed under load was mended: the pickup's second run was counted when the ledger showed its write, before it returned (the race was the test's). In the built image the private end-to-end driver passed 188 steps (181 at 0.14.3), expecting 0.15.0: the container lists 68 tools and 70,399 characters, none of them a lock tool, and a call to each lock tool is "Tool … not found"; `board_get`'s description names the build lines; `repo_list` carries the note for a config with a `locks` key; and, with a line of one place configured by `repo_configure` and the main checkout's runner written again when its session opened, run on the host with `sh`: a green run holds place 1 and `board_get` answers it as the holder; a `fmt` run, a kind no line names, runs at once; a `build` run waits, saying who holds the place, and runs once the first ends, its record's `waited` above zero and apart from its `seconds`; and the line is empty after.

### 33.11 The surface

- **MCP tools:** 70 (68 where the service runs no command); `lock_acquire`, `lock_release` and `lock_list` removed, none added. The fingerprints of `server/tests/surface.test.ts` moved with the three tools (the whole list in both places, the builder's two) and with the descriptions of `board_get` (the whole and the builder's), `session_close` (all four), `context_pack` and `repo_list` (the whole list in both places).
- **Answers:** `board_get` and the snapshot's state (`lines`, where the config names one; no `locks`); `session_close` (no `releasedLocks`); the project pack (no `locks`, no `heldLocks`, no "Locks held"); the track pack (no `locks`); a run record and `evidence_list` (`waited`); `repo_list` (`note`); `running` on an `ahead` row and on the board (`waits for the build line, position 2, 6 min`); the server's repository summary (no `locks`).
- **Refusals:** the config's line errors; a run whose line cannot be joined (the runner exits 2; `evidence_run` refuses and records nothing); a result whose `waited` is not whole seconds.
- **Stored:** the config's `commands.lines` (optional; in 0.15.0 also `commands.landing.line`, which 0.15.1 took out, 33.13); a run record's `waited` (optional); the config's `locks` is no longer given a default. Outside the records: the line's folder under the main checkout's `.temp/tally/lines/`, and in a turn's result folder `waiting` and `waited`. **Going back,** read against 0.14.3's code at `ca5ae47`: its config schema is a plain object that drops a key it does not name, so it reads both line keys as absent and nothing waits (its `repo_configure` keeps them on disk, since it writes the merge it was given; its `tally init` and `tally import` write a parsed config and would drop them); it applies its own default to a config with no `locks` key; it reads each result field by name, so a result's `waited` file is passed over and the folder moved to `taken/` whole; its run record schema is a loose object, so a record with `waited` keeps it when 0.14.3 writes the evidence file back, though nothing of 0.14.3 shows it; it never reads or writes the line's folder, and a runner or turn's script written by 0.15.0 goes on using the line, in shell, until its session opens again under 0.14.3 (a turn waiting in the line under 0.14.3 has the wait counted in its hour); it reads the `locks.json` it left, and shows as held only a lock whose session is still open.
- **The command line:** no verb is added; `tally usage` ranks the three tools' past calls as not listed. A host build of 0.14.3 that writes the config through `tally import` drops the line keys.
- **What changes for a caller:** the three lock tools answer "Tool not found"; a repository that wants the line names it in `commands.lines`, and without it nothing waits; with it, a run of a listed kind may wait before its command starts, and its record says how long; `session_close` answers no `releasedLocks`; a builder's address lists 25 tools.

### 33.12 Left out

The direct landing holds one place per check, not one for the whole landing (33.5): holding one across checks would need a holder process that outlives each check and watches this one. A line shared by several repositories, a line per track, and a limit on how long a turn may wait in the line are not built. `RULES.md` rule 5 says the line's places are live state, and rule 10 that the harness's scripts make and give back the line's tickets and places.

### 33.13 The fix round (0.15.1)

The planner's review of 0.15.0 (its own run of the suite, the driver on the image, the image's lists, live probes with real processes on a scratch service and in a container, the board in a browser at 1024 and 1600 pixels) and an independent reader passed the line's protocol, its config's refusals, the landing's wait, `evidence_run`'s wait, the trim and the board, and accepted the place taken by one link, the direct landing's place for each check and the project pack's lock names. They found one fault of weight, four of middling weight and two small ones. 0.15.0 was not released by itself: it and this round ship together as 0.15.1. The round:

- **A machine's sleep no longer hands a live holder's place on** (P1). A waiter judged a beat by the clock without asking whether it had itself been asleep; after a laptop slept past 30 seconds with a run waiting, the waiter's two-second sleep ran out before the holder's five-second beater, and it took the place while the holder's command still ran (10 of 10 tries by the reader, 3 of 3 by the planner at the real timing). Now each round of `line_wait` keeps when it started; a round that starts more than `lateSeconds` (10) after the one before means the waiter was paused, and then, as from the moment a waiter joins or joins again, it judged nothing quiet for `holdOffSeconds` (10, twice the beat; since 0.15.2, until enough of its own rounds have started on time, 33.14): no sweep of tickets, no freeing of a place, no dropping of a holder's ticket, since all three ask `line_quiet`, which asks `line_judging`. A judgement made more than `lateSeconds` into its own round is refused too, for a pause in mid-round. An absent place, or one whose ticket is gone, is still taken at once: a free place is no judgement. `assertTiming` refuses a late round not shorter than the quiet limit less the beat (a shorter pause cannot quiet a live beat) and, in 0.15.1, a hold-off shorter than the beat and the poll (every live beater must have had a round; since 0.15.2 the hold-off is a count of rounds, which holds this by construction). The hold-off is in the one implementation, so the runner, the turn, the wrapper and `evidence_run` all have it. A truly dead holder is still freed, and a dead waiter at the head is still swept. Since 0.15.3 neither the late round nor the hold-off is in the code: a beat is judged by what this waiter has seen of it (33.15).
- **The landing's line is named in a line's `kinds`** (P2). Setting `commands.landing.line` alone made `commands.landing` present, and the direct landing reads a present `commands.landing` as "commit first, test each commit in a clean checkout": the reader's probe, three commits ahead and an ignored dependency folder in the worktree, landed without the key and was refused with it, its test failing in a checkout that has no ignored files. A key that says where to wait must not change how a landing tests. Now a line whose `kinds` include `landing` holds the landing's checks; `kinds` takes the runner's words and `landing`, and a kind is in one line at most, so the landing waits in one line. `landingLineOf` is the line that names `landing`, and the turn's script, the direct landing's wrapper and `running` follow it. The runner's `case` holds no branch for `landing` (`runnerKindsOf`), and a config whose only line holds `landing` alone gives a runner with no line; `land`, the runner's word for a check made before landing, stays an ordinary kind. `commands.landing.line` is no key of the config: `repo_configure` refuses it as any key the schema lacks ("the config has no place for 'commands.landing.line'"), and a config on disk that holds it (written by hand, or by 0.15.0's `repo_configure`) reads without it, the plain object dropping the key, so a `commands.landing` of nothing else reads as present and empty, the clean landing a present `commands.landing` has always meant.
- **The runner is replaced by a rename** (P3). `writeRunner` wrote the file in place, and `sh` reads a script a buffer at a time: while a run waited in the line, the runner's tail was unread on disk, and a `session_open` in that worktree rewrote it under the running shell (the planner's probe: after the wait the shell ran a fragment of a line as a command). Now it is written to a temporary name beside it, made executable and renamed, so a shell already running keeps its own file. The other generated scripts were already so: the turn's script is written once per attempt under its own name, the waiting script once per ticket, and the wrapper on each use, each by a temporary name and a rename.
- **A config change reaches the runners of the sessions already open** (P4). When `repo_configure`'s change includes `commands`, the repository is read again and the runner written again (by the rename) for each worktree with an open session, as that session's open would; the answer gains `runners: { written, failed? }`, naming each worktree whose runner could not be written, and the change stands whatever they are. Its description and input are unchanged. A config edited by hand reaches a session's runner when that session opens again, and a trial's runner keeps the lines it started with.
- **A turn's wait is never counted for a moment** (P5). The turn's script removed `waiting` and wrote `waited` some lines later, so a tick between the two read a wait of 0 and could fail a turn that had waited past an hour. It now writes `waited` (by a temporary name and a rename) as soon as it holds its place, and then removes `waiting`; `lineWaitOfTurn` reads `waiting` first, so it never sees neither.
- **Only a run that joined a line writes `waited`** (P6). In 0.15.0 the runner wrote `waited` as 0 without a line, so every runner record of a repository with no line gained `waited: 0` while `evidence_run` wrote none there. Now the runner of a repository with no line holds no word `waited`, its result folder and its records are those of 0.14.3, and a run of a kind no line names writes none; a run that joined and found its place free records 0.
- **A dead shell nobody reaped gives its place back** (P7). The beaters beat while `kill -0` found their shell, and `kill -0` succeeds on a zombie: a holder killed under a parent that never reaped it kept its place for as long as that parent lived. `tally_alive` (`land/alive.ts`), the one function both the line's beater and the turn's (`beaterLines`) now loop on, is `kill -0` and, where `/proc/<pid>/stat` can be read, a state that is not `Z`.
- **`evidence_run` and a client that has gone** (P8). The request's signal reaches `runEvidence`; if the call is given up while the wrapper has not yet written its `waited` file, the wrapper is sent `TERM`, its trap leaves the line, and the call is refused: "the call was given up while it waited in the build line, so nothing ran and nothing is recorded". Once the command has started it runs and is recorded as before. A record's `started` is the time its command started, the call's time plus the wait; its `head` and `dirty` are read when the call arrives, before the wait, where the runner reads them after its wait, just before its command.
- **The words** (P9). `repo_list`'s note says one thing: "its config still holds a `locks` key, which nothing reads since 0.15.0; a build line (`commands.lines`) is what took its place". The guide's 10.31, the README and the sentences of this section that the round made untrue say the new shape.

**The windows, as they now stand** (33.9 as amended): a holder paused alone past the quiet limit, its container paused or its process stopped while the waiters run on, cannot be told from a dead one; where `/proc` cannot be read (BSD, macOS), a zombie still beats until its parent reaps it; and an `evidence_run` call given up in the instant its wrapper takes its place, between the check of the `waited` file and the wrapper's `TERM`, may let its command run with nothing recorded. The runner written again under a waiting run is no window since P3, and a machine's sleep, once or twice, since P1 and 0.15.2's count of rounds (33.14).

**Going back to 0.15.0**, read against its code: it does not know `landing` among a line's kinds, so its config schema refuses a config that names it ("Invalid option"), and the repository cannot be opened until `landing` is taken out of the line; it reads a run record without `waited` as any record; and its runner, written in place, is again exposed to P3. Going back to 0.14.3 is as 33.11 says, with no `commands.landing.line` to drop.

What was measured: the tool list did not change in this round (70 tools and 73,170 characters where commands run, 68 and 70,399 where none does, the builder's 25 and 26,083, the reviewer's 15 and 18,525; the ten tight descriptions 5,698; the four fingerprints hold). **The suite:** 2,854 tests passed and one gated check in 449 files (2,832 in 442 at 0.15.0). Each item's tests were seen failing first for the reason the item gives, or, where a control was named, with the fix taken out: the hold-off taken out (P1's pause and late-join tests, each on its assertion that the waiter took the place); the old shape on the old code (P2: the reader's probe, landed without the key and refused with it); the in-place write (P3: the waiting run exited 2; at this tip P1's longer functions had moved the end of the runner's wait block past what `sh` first reads, so the test makes the runner's tail long enough to be unread at the next buffer); the runner not written again (P4); the old order (P5); `waited` written without a line (P6); the zombie beating on (P7); the signal not passed and the call's time as `started` (P8). In the built image the private end-to-end driver passed 191 steps (188 at 0.15.0), expecting 0.15.1: among them, `repo_configure` refuses `commands.landing.line`, takes a line whose kinds name `landing` with no `commands.landing`, and writes the open sessions' runners again, and the runner of a session open since before the line was named waits in it and holds no branch for `landing`.

### 33.14 The second fix round (0.15.2)

The planner's review of 0.15.1 (its own run of the suite, the driver on the image, the image's list tool by tool, and live probes with real processes of every case P1 to P8 were written for, a clock stepped a minute forward and back among them) and a second independent reader found one fault of weight that is rare, the tests' processes left running, and small things. 0.15.1 was not released by itself: it and this round ship together as 0.15.2. The round:

- **The hold-off counts the waiter's own on-time rounds, not seconds of the clock** (Q2; replaced in 0.15.3 by the seen beat, 33.15, and with it `lateSeconds`, the late round and its line). 0.15.1 held a waiter off for ten seconds of the wall clock from its late round; a second, short sleep inside those ten seconds used them up while nothing ran, and the gap it made was short enough to count as on time. The reader's probe (both groups stopped 40 s and continued, the holder's beater kept back to stand for a sleep the machine froze, everything stopped again for 8 s a second later): the waiter took the live holder's place two seconds before the beater ran, 2 of 2, twice. Now `line_steady` counts the waiter's rounds in a row that started on time: 0 at a join, at a join again and after a late round, plus one for each round whose gap from the one before is at most `lateSeconds`. A judgement is allowed only when it has reached `steadyRounds` = ⌈(beat + poll) / poll⌉ + 1, five at the real timing; each of those rounds holds a whole `sleep pollSeconds` on the clock the beater sleeps on, whatever the wall clock did meanwhile, so by then every live beater has slept out its beat and written. The refusal of a judgement made more than `lateSeconds` into its own round stays. `holdOffSeconds` is gone: the hold-off is the count, and it holds 0.15.1's second rule by construction. A dead holder is freed when its beat has been quiet for 30 s and the waiter's five rounds have run, as before to within a round. A waiter on a machine so slow that every round starts late never judges, which is the safe side; when it has been kept from judging a place whose beat looks quiet for longer than the quiet limit it says so once, in the waiting line's words: "tally: waiting for the build line, position 1; place 1 looks quiet, and this run does not judge it, since its own rounds keep starting late".
- **The tests leave no process behind** (Q1). The planner found 166 processes of 43 scratch folders running on the machine, the commands of runs the tests had started: a passing test left the orphaned command of a holder whose shell it had killed, waiting for ever for a file in a folder already removed, and every failing control left one more. Now every process group a test of the line starts is registered (`ownGroup`, `tests/support/groups.ts`), one `afterEach` kills each with `KILL` and then checks that each is gone, failing the test if not, and the test commands' waits end by themselves when their folder is gone or after a minute. After a whole run of the suite, no process whose command names a scratch folder is left.
- **Small things** (Q3). An open session whose worktree is gone is named in `repo_configure`'s `runners.failed` and its folder is not built again. The turn's script writes `waited` on every way out of its wait, taken, cancelled, replaced or unusable, before it removes `waiting`. `evidence_run`'s `started` is the time just before its command was spawned plus the wait, and its `seconds` the elapsed milliseconds less the wait's, divided by 1000, so it keeps the three decimals a run with no wait has (0.15.1 could write 2.0869999999999997). `writeRunner` and the wrapper remove their temporary file when a write, a `chmod` or a rename fails.
- **`evidence_run` and its client, as they stand.** Over stdio the input ending while an `evidence_run` waits in the line gives the run up as a client's abort does, since the SDK aborts every open handler when the transport closes: the call leaves the line and nothing is recorded. A call given up while it waits leaves its log file, empty, where it was made. A call given up after its command has started is recorded as before.
- **The words** (Q4). The guide says plainly which holder a waiter spares and what holds after a sleep, and this section's sentences that 0.15.2 changes are amended where they stand (33.9, 33.13).

What was measured: the tool list did not change (70 tools and 73,170 characters where commands run, 68 and 70,399 where none does, the builder's 25 and 26,083, the reviewer's 15 and 18,525; the ten tight descriptions 5,698; the four fingerprints hold). **The suite:** 2,865 tests passed and one gated check in 452 files (2,854 in 449 at 0.15.1), and afterwards no process whose command names a scratch folder. Each item's tests were seen failing first for the reason the item gives: 0.15.1's clock hold-off for the chain (the waiter took the place before the beater ran) and for the line said once (nothing said); the hook's kill taken out (the hook's own check and the next test failed); a passing run of the runner's end tests leaving one tree before Q1; the gone worktree counted as written; `waited` written only when the place was taken; temporary files left after a failed rename; `started` taken from the call; 0.15.1's subtraction of seconds; a command already started killed too; the signal not passed. The dead-holder take and the zombie's take are asserted to happen within the test's own limit, and with judging taken out they never happen. In the built image the private end-to-end driver passed its 191 steps, expecting 0.15.2.

### 33.15 The third fix round (0.15.3)

The planner's review of 0.15.2 and a third independent reader, who read the hold-off alone, found that the count of on-time rounds proves the holder's beater has written since the last late round but does not bound how old that beat is by the wall clock, which the quiet test still read: whole seconds are compared, so a round counted as on time with a real gap just under eleven seconds, and with a wall clock the reader could move (`line_now` adding an offset read from a file, every `sleep` keeping real time, as a suspend does) five on-time rounds, the holder's beat, three jumps of about 8 s in three sleeps running and one of 9 s at the start of the next round let the waiter judge the beat 37 s old and take the live holder's place, first try. 0.15.2 was not released by itself: it and this round ship together as 0.15.3. The rule no longer rests on arithmetic about the clock:

**A beat is quiet only when both hold: it is older than the quiet limit by the clock, and this waiter has read that same beat, unchanged, in `steadyRounds` rounds of its own in a row.** The second half is enough against any clock: between two of its rounds the waiter sleeps a whole `pollSeconds` on the same clock the beater sleeps on, whatever the wall clock did meanwhile, so through `steadyRounds` looks a live beater has had `(steadyRounds - 1) × pollSeconds` of awake time, at least a beat and a poll, and has written. The first half stays because a beater slowed by load, on a clock that did not jump, keeps its place for the whole quiet limit.

- **What a waiter has seen** (`line_seen`, `land/line-shell.ts`) is one file a ticket it watches, `tickets/<its ticket>/seen/<watched ticket>`, holding the beat last read, how many of its rounds in a row it has stayed the same, and the round it was last counted in; it dies with the waiter's ticket and starts empty at a join and a join again. The key is the beat's own ticket, so the sweep's look at a holder's ticket, `line_try`'s look through its place and `line_inspect`'s look after the seize count once in a round. A beat that changed, either way, starts the count again; a round that skipped a look does too.
- **A round counts** (`line_round_no`, numbered by `line_wait`) only if it began at least `pollSeconds` after the last one counted and the sleep before it measured at least `pollSeconds` by the clock, so a `sleep` that fails or returns at once does not run the count up; at a `pollSeconds` of 2 or more, as at the real timing, a sleep that did not sleep measures 0 or 1 whole seconds and is never counted. Outside a round nothing is judged quiet, but a beat that cannot be read (its ticket gone), which is free at once as before.
- **Gone:** `lateSeconds`, the late round, `line_steady`, the refusal of a judgement late in its own round, and the line "its own rounds keep starting late". A slow round is still a round in which the beater had at least as long. `assertTiming` keeps one rule, a quiet limit longer than the beat; `steadyRounds` is computed as before, five at the real timing.
- **As it was:** a waiter already there takes a dead holder's place as soon as its beat is past the quiet limit, its count long full by then, and one that joins afterwards after `steadyRounds` rounds; a dead waiter at the head is swept by the same rule; an absent place is taken at once. The rule is in the one implementation, so the runner, the turn, the wrapper and `evidence_run` all have it.
- **What it costs a round:** for each ticket other than the waiter's own (the sweep) and for each place (the try), one read of the beat and one of its seen file, and one write of the seen file in a counted round or when the beat changed; a second look in the same round reads both and writes nothing.

**The windows that remain:** a holder paused alone (its container paused, its process stopped) while the waiters run on cannot be told from a dead one; where `/proc` cannot be read, a zombie beats until its parent reaps it; and the instant in which an `evidence_run` call is given up while its wrapper takes its place. A clock stepped back kept a dead holder's place longer by the step, as before: the rounds did not count until the clock had come back past the last counted one (since 0.15.4 it costs one round, 33.16).

What was measured: the tool list did not change (70 tools and 73,170 characters where commands run, 68 and 70,399 where none does, the builder's 25 and 26,083, the reviewer's 15 and 18,525; the ten tight descriptions 5,698; the four fingerprints hold). **The suite:** 2,871 tests passed and one gated check in 453 files (2,865 in 452 at 0.15.2), and afterwards no process whose command names a scratch folder. The rule's tests move the wall clock by an offset file and keep every `sleep` real: the reader's sequence (a full count, jumps just under 0.15.2's late limit in three sleeps running and one at a round's start), one jump of ten times the quiet limit right after a beat, a dead holder with jumps, a join beside an old dead beat (taken after `steadyRounds` rounds, not before) and beside a beat old by the clock but alive (never), a waiter whose `sleep` returns at once, and two looks in one round counted once. Seen failing: the reader's sequence and the sleepless waiter on 0.15.2's rule; five of them with the seen count taken out; the two liveness tests with nothing ever quiet; the two looks counted each, which freed a dead holder in round 2 of 3; and the sleepless waiter with the gap between rounds alone, without the measured sleep. The stop-and-continue tests of whole process groups still hold; the chain of 33.14, whose holder's beater was held back alone while the waiter ran, is for those seconds a holder paused alone, which this rule cannot tell from a dead one, and is kept with holder and waiter stopped and continued together. In the built image the private end-to-end driver passed its 191 steps, expecting 0.15.3.

### 33.16 The fourth fix round (0.15.4)

A fourth independent reader read the rule of 0.15.3 against every movement of the clock it could make and found no live holder taken. It found two small things and leftovers, and this round is the release, 0.15.4:

- **A clock stepped back costs one round, not the step** (S2). A round counted only when it began at least `pollSeconds` after the last one counted, so after a step back of X the gap stayed below the poll until the clock passed the old count again, and no round counted for X: the reader's probe at the real timing, a step of 60 s back and the holder killed 6 s later, had its place taken 60 s after its death, against 28 s with no step. Now, when a round begins before the last one counted, `line_counted_at` moves back to a poll before this round's start (one condition in `line_wait`): this round stays uncounted where its measured sleep was short, as the sleep across a step back measures, and the next one counts. The test, on the moved clock of 33.15 (a quiet limit of 11 s, a poll of 1 s): a step back of 110 s, one more beat of the holder, then its group killed; its place is taken within three times the quiet limit of the death (the whole test took 16.5 s in the run seen), and with the count left frozen, as in 0.15.3, it is not taken within 33 s. A holder that died before a step back is kept until the clock passes its last beat again by the quiet limit (33.9).
- **The sleepless test fails without the measured sleep** (S1). 0.15.3's test of a waiter whose `sleep` returns at once could pass with the measured sleep taken out (the reader's run; 33.15 records one in which it failed): its one jump let the gap count one round more, and busy rounds were then counted once in two real seconds, in which the live beat changed. Its waiter's clock now moves on a poll each round in its `line_say`, outside the measured sleep, so every round's gap is a poll while no sleep sleeps; with the measured sleep in, no round after the first counts and the live holder keeps its place, and with it taken out the count fills within milliseconds beside an unchanged beat and the place is taken (seen in 188 ms).
- **Leftovers** (S3). `lateSeconds`, gone from the code since 0.15.3, is gone from the tests' timings too. In 33.9: a holder paused alone includes one in a virtual machine with a kernel of its own, paused while the waiters run on; the clock's bullet says what a step either way does now; and a waiter's seen files for tickets since swept stay until its own ticket goes.

What was measured: the tool list did not change (70 tools and 73,170 characters where commands run, 68 and 70,399 where none does, the builder's 25 and 26,083, the reviewer's 15 and 18,525; the ten tight descriptions 5,698; the four fingerprints hold). **The suite:** 2,872 tests passed and one gated check in 453 files (2,871 at 0.15.3), and afterwards no process whose command names a scratch folder. In the built image the private end-to-end driver passed its 191 steps, expecting 0.15.4.
