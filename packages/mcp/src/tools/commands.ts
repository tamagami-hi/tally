import { resolve } from "node:path";
import type { ServerContext } from "@modelcontextprotocol/server";
import { z } from "zod";
import { KINDS_AND_WORDS, Records, assertTargetLandable, assertTargetWritable, landAndRecord, landingLog, landingTarget, landTrack, loggedTests, runEvidence, trackOf, type CommandPlace } from "@tally/core";
import { withAdd } from "./land.ts";
import { defined } from "../defined.ts";
import { ok } from "../respond.ts";
import { inSession, type RepoSource } from "../source.ts";
import { isListed } from "../meta.ts";
import type { ToolHost } from "../decorate.ts";

const LAND_RUN = "Land the session's track here: rebase, the configured tests (logged in the worktree), a commit as the operator from messageFile and the named files, a fast-forward. With commands.landing the commit comes first and each commit ahead of main is tested in a clean checkout; a failure names the commit and log, undoes the commit and leaves its files staged. With milestone and task it records the task and frees its claim (`recording`); else use task_land. Refused at once if the operator checkout is off main or holds uncommitted changes to a file the landing changes.";

const EVIDENCE_RUN = "Run a command in the session's worktree with the landing environment, log it under .temp/<track>/tally/ and record it (cargo, vitest and pytest totals are read). A `red` that exited 0 or shows no failed test, or a `green` that did not exit 0, is kept as `other`; `notice` says why. A task it cannot record for is refused before the run; after it, `recorded: false` and `problem` say when no record was written. A program not found, or an exit of 126 or 127, is never recorded: the answer gives the runner line.";

const landInput = { sessionId: z.string(), files: z.array(z.string()).default([]), messageFile: z.string().optional(), verifiedCode: z.string().optional(), milestone: z.string().optional(), task: z.string().optional(), add: z.boolean().optional() };

const runInput = { sessionId: z.string(), milestone: z.string(), task: z.string(), kind: z.enum(KINDS_AND_WORDS), command: z.array(z.string()).min(1), note: z.string().optional() };

function registerLandRun(server: ToolHost, source: RepoSource): void {
  server.registerTool(
    "land_run",
    { description: LAND_RUN, inputSchema: landInput },
    ({ sessionId, files, messageFile, verifiedCode, milestone, task, add }) => inSession(source, sessionId, async (repo, session) => {
      trackOf(repo.config, session.track);
      const target = withAdd(landingTarget(milestone, task), add);
      await assertTargetLandable(repo, target);
      await assertTargetWritable(repo, session, target);
      const log = landingLog(session.worktree, session.track);
      const lines: string[] = [];
      const options = { track: session.track, files, ...(messageFile === undefined ? {} : { messageFile: resolve(session.worktree, messageFile) }), ...(verifiedCode === undefined ? {} : { verifiedCode }) };
      const deps = { runTests: loggedTests(log), log: (line: string) => lines.push(line) };
      if (target === undefined) return ok({ ...(await landTrack(repo, options, deps)), log, lines });
      const { landed: { marker: _marker, ...landed }, recording } = await landAndRecord(repo, options, deps, target, session);
      return ok({ ...landed, log, lines, recording });
    }),
  );
}

const signalOf = (extra: unknown): AbortSignal | undefined => (extra as Partial<ServerContext> | undefined)?.mcpReq?.signal;

function registerEvidenceRun(server: ToolHost, source: RepoSource): void {
  server.registerTool(
    "evidence_run",
    { description: EVIDENCE_RUN, inputSchema: runInput },
    ({ sessionId, ...input }, extra: unknown) => inSession(source, sessionId, async (repo, session) => ok(await runEvidence(repo, session, await new Records(repo).readLedger(), defined(input), new Date(), signalOf(extra)))),
  );
}

export function registerCommandTools(server: ToolHost, source: RepoSource, place: CommandPlace): void {
  if (isListed("land_run", place)) registerLandRun(server, source);
  if (isListed("evidence_run", place)) registerEvidenceRun(server, source);
}
