# Tally

[![TypeScript 5](https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&logo=typescript&logoColor=white)](tsconfig.base.json)
[![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-397832?style=flat-square&logo=nodedotjs&logoColor=white)](package.json)
[![Git worktrees](https://img.shields.io/badge/Git-worktrees-F05032?style=flat-square&logo=git&logoColor=white)](packages/core/src/tracks/)
[![MCP](https://img.shields.io/badge/MCP-stdio_%26_HTTP-262626?style=flat-square)](packages/mcp/)
[![Docker Compose](https://img.shields.io/badge/Docker-Compose-2496ED?style=flat-square&logo=docker&logoColor=white)](compose.yaml)

[![React 19](https://img.shields.io/badge/React-19-087EA4?style=flat-square&logo=react&logoColor=white)](packages/web/)
[![Hono 4](https://img.shields.io/badge/Hono-4-E36002?style=flat-square&logo=hono&logoColor=white)](packages/server/)
[![Vite 7](https://img.shields.io/badge/Vite-7-646CFF?style=flat-square&logo=vite&logoColor=white)](packages/web/package.json)
[![Vitest 4](https://img.shields.io/badge/Vitest-4-556F14?style=flat-square&logo=vitest&logoColor=white)](vitest.config.ts)

**Coordinate parallel coding agents in Git worktrees, check their changes against the latest main branch and trace each completed task back to a commit.**

Tally gives developers and agents a shared view of who owns a task, what changed, which checks ran and what reached `main`. Agents work in parallel. Each repository has one queue for integrating changes. You can follow the work from the terminal, a live board or a Model Context Protocol (MCP) client.

[Try it locally](#try-it-locally) · [Two-agent walkthrough](#two-agents-one-main-branch) · [Use it from Claude Code](#quick-start-with-claude-code) · [Connect an agent](#connect-an-agent) · [User guide](GUIDE.md) · [Design history](DESIGN.md)

## Two agents, one main branch

Imagine two agents working on an export feature. One changes the API response and the other builds a download button. Both branches pass their own tests. The API change lands first. The dashboard agent's earlier test result now describes a combination of code that will never ship.

Tally calls each branch and its worktree a **track**. A **landing** is the checked integration of a track into the repository's main branch. With per-commit checks configured, the second landing tests the dashboard change against the API that actually landed.

```mermaid
sequenceDiagram
    participant A as API agent
    participant B as Dashboard agent
    participant T as Tally
    participant G as Git main
    A->>T: Claim API task
    B->>T: Claim dashboard task
    A->>T: Request landing
    B->>T: Request landing
    T-->>A: First turn
    A->>T: Checks pass on candidate
    T->>G: Fast-forward API changes
    T-->>B: Next turn against updated main
    B->>T: Integration check fails
    T-->>B: Return failing commit and log
    B->>T: Fix and request a new landing
    T-->>B: New turn
    B->>T: Checks pass
    T->>G: Fast-forward dashboard changes
```

The example assumes the configured checks exercise the API contract. Tally can enforce that a check ran. It cannot detect a missing assertion. For changes that must be tested together before either lands, an operator can combine tracks in a temporary [trial worktree](packages/core/src/trials/) with `trial_start` and remove it with `trial_end`.

## Try it locally

Use **Node.js 24 or newer**, npm and Git. Start in the Tally checkout.

```bash
npm ci
npm run build
node packages/cli/dist/main.js version
```

### Find a commit missing from the ledger

This Bash example creates a disposable repository, sets an identity only inside it and makes a change outside Tally. Run the blocks in the same shell. No agent, API key or Docker service is required.

```bash
unset TALLY_URL
demo=$(mktemp -d)
git init -q -b main "$demo"
git -C "$demo" config user.name "Tally Demo"
git -C "$demo" config user.email "demo@example.invalid"
git -C "$demo" commit -q --allow-empty -m "Initial baseline"
tally_demo() { node packages/cli/dist/main.js --repo "$demo" "$@"; }
tally_demo init --name Demo --baseline "$(git -C "$demo" rev-parse HEAD)"
git -C "$demo" add docs/records
git -C "$demo" commit -q -m "records: start tracking"
echo "Hello" > "$demo/example.txt"
git -C "$demo" add example.txt
git -C "$demo" commit -q -m "Add example"
tally_demo ledger check
```

The first check deliberately exits with status 1 and prints the short commit ID beside `Add example`. Git contains a change the ledger cannot explain. For this example the change belongs to no planned task, so record it as other work:

```bash
tally_demo task other "$(git -C "$demo" rev-parse HEAD)" "Add example"
tally_demo ledger check
tally_demo status
```

The second check prints **the ledger covers every commit on main**. For planned work, associate the commit with its task instead. `task other` accounts for a commit without increasing the completed task count.

### Open the live board

```bash
tally_demo serve
```

Open [localhost:47560](http://127.0.0.1:47560/) and stop the server with Ctrl+C. This small repository demonstrates commit accounting. For a multi-track configuration, see the [three-track example](examples/three-tracks.config.json) and [setup guide](GUIDE.md).

## How Tally determines progress

| Question | Where the answer comes from |
| --- | --- |
| Did the change land? | The [ledger](packages/core/src/ledger/) associates a task with commits on the main branch. A claim or passing test alone does not complete it. |
| Who is working on it? | A [session](packages/core/src/state/) binds a repository, worktree and track. Claims expire with that session; a place in a build line lasts as long as its command. |
| Why was it built this way? | Tasks can cite decisions, questions and context records. The `covering` tool finds records relevant to a task or changed paths. |
| What was checked? | [Evidence records](packages/core/src/records/) describe individual runs and retain log hashes. The board can show whether a log still matches its record. |
| What shipped together? | [Release records](packages/core/src/releases/) group tasks by release. A release mark records history without deploying anything. |
| What should the next agent read first? | `context_pack` builds a brief from the records alone, at the project, track, milestone or task level. `tally views claude` keeps a standing block in `CLAUDE.md` between `<!-- tally:standing -->` markers, rewritten whole from the ledger. |

Long-lived records live under `docs/records/` in the **tracked project**. Tally writes them through its CLI, service or MCP tools. With automatic records commits enabled, those changes appear under the `records:` prefix. A repository that commits its records at the end of each phase can save them early with `records_commit`, for example before a push in the middle of a phase. The ledger skips its own bookkeeping when checking coverage.

Short-lived session state stays outside Git. Closing a session releases its claims while the next agent can still read the handoff, decisions and recorded checks. See the [record and session rules](RULES.md).

## Inside the landing queue

A ticket moves from `queued` to `turn` and ends as `landed`, `failed` or `cancelled`. The [queue implementation](packages/core/src/land/queue.ts) distinguishes waiting for permission to run from actually executing a landing.

1. **Request.** `land_start` returns a ticket. If a track has a path restriction, Tally checks the named files and changes already on the branch. Naming a permitted file cannot hide an unrelated commit.
2. **Wait.** In the service, the ticket's `run` is a waiting script: run it once in the background and it prints the ticket's place, runs the turn's checks in the agent's own shell, and exits with how the landing ended (0 landed, 1 failed, 2 cancelled). `land_wait` is the polling way, and the server over stdio, which has no tick, answers the command only at the turn. At its turn the candidate is checked against the current main branch.
3. **Check.** With `commands.landing` configured, Tally tests candidate commits in a clean detached checkout. Path-based rules choose checks per commit. A commit with no matching check is refused. Tip-only checking is an explicit alternative.
4. **Integrate.** Successful checks allow a fast-forward. A failed check leaves main unchanged. If the landing created a commit, its changes return to the staging area so the agent can fix and retry.

If main moves while a turn's checks run, for example because the operator commits straight to main, the turn is prepared again on the new main and its command runs again (the waiting script does that by itself). Commit to main between landings rather than during a turn.

| Failure to investigate | Relevant implementation or test |
| --- | --- |
| The branch includes a file outside the track | [Track path tests](packages/core/tests/land/track-paths.test.ts) |
| Different commits require different checks | [Per-commit checks](packages/core/tests/land/commit-checks.test.ts) |
| A session stops while holding a turn | [Queue recovery](packages/core/tests/land/queue-recovery.test.ts) |
| A landing is cancelled during its turn | [Cancellation tests](packages/core/tests/land/cancel-turn.test.ts) |
| A task has unresolved review findings | [Review gaps](packages/core/src/ledger/review-gaps.ts) |

## Architecture

```mermaid
flowchart TD
    Agents[MCP clients] --> MCP[MCP tools]
    Browser[React board] --> HTTP[Hono API and event stream]
    CLI[Command line] -->|TALLY_URL set| HTTP
    CLI -->|Standalone| Core[Core operations]
    HTTP --> Core
    MCP --> Core
    Core --> Git[Branches and worktrees]
    Core --> Records[Versioned JSON records]
    Core --> State[Session state]
```

The five npm workspaces separate workflow rules from the interfaces that expose them.

| Package | Responsibility | Where to start reading |
| --- | --- | --- |
| [Core](packages/core/) | Git operations, ledger, file locks, evidence and integration | [Ledger checks](packages/core/src/ledger/check.ts) · [Landing](packages/core/src/land/) |
| [MCP](packages/mcp/) | Tool definitions, input validation, roles and responses | [Tool implementations](packages/mcp/src/tools/) · [Role definitions](packages/mcp/src/roles.ts) |
| [Server](packages/server/) | HTTP endpoints, repository selection and change notifications | [Repository API](packages/server/src/repo-api.ts) · [Watcher](packages/server/src/watcher.ts) |
| [Web](packages/web/) | React dashboard, branch graph and evidence inspection | [Live data](packages/web/src/live.ts) · [Components](packages/web/src/components/) |
| [CLI](packages/cli/) | Terminal commands, service delegation and build version checks | [Commands](packages/cli/src/commands/) · [Remote mode](packages/cli/src/remote.ts) |

### What the board shows

The service watches repositories for changes and sends updates through server-sent events. The browser reads the same underlying records used by the CLI and agents.

- **Board and Tracks** show open tasks, active sessions, waiting work and branch progress.
- **Graph** shows which commits have reached the main branch and where the worktrees diverge.
- **Evidence** connects tasks to recorded checks and their logs. A hash mismatch identifies a log that changed after it was recorded.
- **Done and Cycles** let an operator revisit completed milestones, landed tasks and past sessions.
- **Decisions** allow an operator to confirm or dispute the wording an agent recorded on their behalf.

## Connect an agent

### Quick start with Claude Code

Build Tally once, from its checkout, and remember where it is:

```bash
npm ci && npm run build
export TALLY="$PWD"
```

Then, in the same shell, go to the repository you want to track. It needs at least one commit. Create its records, commit them and register Tally as an MCP server:

```bash
cd /path/to/your/project
node "$TALLY/packages/cli/dist/main.js" init --name "My project" --baseline "$(git rev-parse HEAD)"
git add docs/records && git commit -m "records: start tracking"
claude mcp add tally -- node "$TALLY/packages/cli/dist/main.js" --repo "$PWD" mcp
claude mcp list
```

The last command should show `tally` as connected. The server is registered for you in this project only. Start Claude Code there and ask it to open a Tally session and show the board.

### Other clients and endpoints

Tally supports MCP over stdio and Streamable HTTP. For stdio, configure the client to launch this command with absolute paths:

```bash
node /absolute/path/to/tally/packages/cli/dist/main.js --repo /absolute/path/to/project mcp
```

For HTTP, start the service first. Choose an endpoint based on the work the client should perform.

| Endpoint | Intended use |
| --- | --- |
| `/mcp` | General coordination across listed repositories |
| `/r/<name>/mcp` | A specific repository, including reads before a session opens |
| `/mcp/builder` | Claim tasks, record evidence and request landings where permitted |
| `/mcp/reviewer` | Inspect changes and evidence, then record findings |
| `/mcp/ask` | Try a client-side question without writing a decision |

In **v0.15.4**, the general endpoint exposes **70 tools** with host command execution available and **68** in agent-run mode. A repository can name build lines in `commands.lines`: a run of a kind a line names, through the runner or `evidence_run`, waits for a place, holds it while its command runs, and gives it back however it ends; a line whose kinds include `landing` holds the landing's checks too; and `board_get` and the board show who holds each place and how many wait. The three named-lock tools (`lock_acquire`, `lock_release`, `lock_list`) left with it. Since v0.14.0 a commit names its task with a trailer line, `Task: M2:5 the fix` (or `Task: other`), and the service records such commits from `main` with no call; `ledger_check` lists in `named` what a trailer names that the ledger lacks; the board shows a task built on an open track's branch and not landed yet; `covering` answers the tasks whose commits touched a file and the tracks changing it; and `track_open` takes `on`, a track to build on, whose landing waits for that track's. Its fix rounds keep any landing from bringing a commit whose trailer names a task its track may not write, refuse a target the session may not write before anything lands, and keep a direct landing's commits from the service's pickup until it has recorded them. Since v0.13.0 a landing runs in one background command, a landing on a task that is not planned needs `add`, and `handoff_write` answers a short acknowledgement. Role-specific endpoints expose smaller sets. The default Docker image uses `TALLY_COMMANDS=agent`, omitting `evidence_run` and `land_run`. The agent runs project checks in its own shell, where the project's toolchain is installed.

### A builder session

| Step | MCP call | What the agent should keep |
| --- | --- | --- |
| Open | `session_open`, then `context_pack` | Absolute worktree path in, session ID, assigned track, brief and runner path out; then the records at the agent's level |
| Claim | `task_claim` | One active task, named by its full ID, with its acceptance criteria and cited decisions. A partial ID is refused with the planned tasks listed. |
| Check scope | `covering` | Decisions relevant to the task or changed paths |
| Verify | Runner script or `evidence_record` | Command result and supporting log |
| Integrate | `land_start`, then its `run` in the background | Ticket, the waiting script's output and its exit code (`land_wait` is the polling way) |
| Hand off | `handoff_write` → `session_close` | Outstanding work, open questions and the last verified result |

A repository can set `roles.builder.lands` to false. In that case the builder leaves a handoff for the coordinator. A reviewer uses `review_record` to preserve findings. A build line (`commands.lines`) makes heavy commands take turns for a shared resource, while notes and the session inbox let tracks flag dependencies without sharing a checkout.

## Run one service for several repositories

From the Tally checkout, create a local configuration if one does not exist:

```bash
test -f .env || cp .env.example .env
```

Review the [environment template](.env.example) and [Compose mounts](compose.yaml). Set the workspace, user and group IDs, and Git configuration for your machine before starting the service.

```bash
docker compose up -d --build
```

Open [the board](http://127.0.0.1:47560/) and choose **Add repository**. Adding a repository without records creates an initial configuration and ledger and commits them as `records: start tracking`. Use a disposable repository first if you want to inspect that change.

To connect Claude Code to the running service:

```bash
claude mcp add --transport http --scope user tally http://127.0.0.1:47560/mcp
```

Set `TALLY_URL=http://127.0.0.1:47560` for CLI operations on service-managed repositories so that the service coordinates writes. Leave it unset for standalone repositories. Keep the service on loopback. Tally can modify worktrees and create local commits. Pushing, releasing and deploying remain separate operator actions.

## Development and verification

| Command | What it checks |
| --- | --- |
| `npm run typecheck` | TypeScript across the workspaces |
| `npm test` | Vitest suites, including temporary Git repositories and browser component tests |
| `npm run coverage` | Coverage for the test suite |
| `npm run build` | Web assets, compiled packages and the CLI version stamp |
| `npm run smoke` | Built MCP server over stdio using protocol revisions 2025-03-26 and 2026-07-28 |

The [smoke test](scripts/smoke.mjs) checks tool discovery, a board read, invalid input and shutdown. The separate [evaluation suite](evaluations/tally.xml) asks 18 questions about a synthetic repository. After `npm run build`, its [fixture script](evaluations/fixture.py) builds that repository in an empty folder through the MCP tools and the CLI, then prints the command that serves it over MCP:

```bash
python3 evaluations/fixture.py "$(mktemp -d)/lumen"
```

For implementation history and compatibility details, see [DESIGN.md](DESIGN.md). For migration, track configuration, check selection and service operation, see [GUIDE.md](GUIDE.md). Contributors should read [RULES.md](RULES.md) before changing the harness.
