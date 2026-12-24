import { readFile, realpath } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { z } from "zod";
import { COORDINATOR_LANDS, TallyError, advance, standsOn, buildersLand, cancelLanding, joinQueue, landingTarget, ticketStates, ticketView, underOf, waitForTicket, writeTicketFiles, type LandingTarget, type Repo } from "@tally/core";
import { deferredInput } from "../deferred-input.ts";
import { ok } from "../respond.ts";
import { inSession, type RepoSource } from "../source.ts";
import type { ToolHost } from "../decorate.ts";
import type { Role } from "../roles.ts";

const MAX_WAIT_SECONDS = 30;

const BUILDER_DOES_NOT_LAND = `a builder does not land in this repository (roles.builder.lands is false): ${COORDINATOR_LANDS} Write it with handoff_write, then session_close.`;

function refusedToBuilder(repo: Repo, role: Role | undefined): void {
  if (role === "builder" && !buildersLand(repo.config)) throw new TallyError(BUILDER_DOES_NOT_LAND);
}

interface UnderTarget {
  target?: { milestone: string; task: string; under?: string[] };
  under?: string[];
}

async function underTarget(repo: Repo, target: LandingTarget | undefined, under: readonly string[] | undefined): Promise<UnderTarget> {
  if (under === undefined) return target === undefined ? {} : { target: { milestone: target.milestone, task: target.task } };
  if (target === undefined) return { under: await underOf(repo, under) };
  return { target: { milestone: target.milestone, task: target.task, under: await underOf(repo, under) } };
}

export function withAdd<T extends object>(target: T | undefined, add: boolean | undefined): (T & { add?: true }) | undefined {
  return target === undefined || add !== true ? target : { ...target, add: true };
}

async function messageOfLanding(worktree: string, message: string | undefined, messageFile: string | undefined): Promise<string | undefined> {
  if (message !== undefined && messageFile !== undefined) throw new TallyError("give the message or a file that holds it, not both");
  if (messageFile === undefined) return message;
  const outside = new TallyError(`the message file must be inside the worktree: ${messageFile}`);
  const real = await realpath(resolve(worktree, messageFile)).catch(() => undefined);
  if (real === undefined) throw relative(worktree, resolve(worktree, messageFile)).startsWith("..") ? outside : new TallyError(`the message file does not exist: ${messageFile}`);
  if (relative(await realpath(worktree), real).startsWith("..")) throw outside;
  return readFile(real, "utf8");
}

export function registerLandTools(server: ToolHost, source: RepoSource, role?: Role, moving = false): void {
  server.registerTool(
    "land_start",
    {
      description: "Join the landing queue with the session's track, never blocking. Then run its `run` once in the background and read its output when it exits (0 landed, 1 failed, 2 cancelled): it waits, runs the turn's checks and prints the end. Where `run` comes only at `turn`, run it then and poll land_wait. No files and no message lands the track's commits; milestone and task record that task, `deferred` as task_land; with neither, the commits' Task trailers do. Refused at once, naming the files, if the operator checkout is off main or has uncommitted changes to a file this lands.",
      inputSchema: { sessionId: z.string(), files: z.array(z.string()).default([]), message: z.string().optional().describe("the commit message"), messageFile: z.string().optional().describe("a file in the worktree that holds the commit message"), milestone: z.string().optional(), task: z.string().optional(), deferred: z.array(deferredInput).optional().describe("the parts this landing leaves undone"), check: z.enum(["each", "tip"]).optional(), under: z.array(z.string()).optional(), add: z.boolean().optional() },
    },
    ({ sessionId, files, message, messageFile, milestone, task, deferred, check, under, add }) => inSession(source, sessionId, async (repo, session) => {
      refusedToBuilder(repo, role);
      const built = await underTarget(repo, landingTarget(milestone, task), under);
      const target = withAdd(built.target, add);
      const text = await messageOfLanding(session.worktree, message, messageFile);
      const ticket = await joinQueue(repo, session, { files, deferred, check, ...(text === undefined ? {} : { message: text }), ...(target === undefined ? {} : { target }), ...(built.under === undefined ? {} : { under: built.under }) });
      const { notice } = await standsOn(repo, session.track);
      await advance(repo, new Date(), moving);
      if (moving) await writeTicketFiles(repo);
      return ok({ ...(await ticketView(repo, ticket.id, moving)), ...(notice === undefined ? {} : { notice }) });
    }),
  );
  server.registerTool(
    "land_wait",
    {
      description: "The polling way to land: wait up to 30 seconds for a landing ticket to leave the state given in `after`. `turn`: run the `run` command now; `landed` and `failed` end the ticket, and a failure's `problem` names the commit, the exit and the log. Call again while it is `queued`, or at `turn` while the script runs.",
      inputSchema: { sessionId: z.string(), ticket: z.string(), after: z.enum(ticketStates).optional().describe("the state you last saw"), seconds: z.number().int().positive().max(MAX_WAIT_SECONDS).default(MAX_WAIT_SECONDS) },
    },
    ({ sessionId, ticket, after, seconds }) => inSession(source, sessionId, async (repo) => ok(await waitForTicket(repo, ticket, after, seconds, moving))),
  );
  server.registerTool(
    "land_cancel",
    { description: "Take a ticket out of the landing queue, or stop one at its turn: its commit is undone, and the script runs no more commits and stops the running check and what it started in its process group. Refused once the ticket has landed.", inputSchema: { sessionId: z.string(), ticket: z.string() } },
    ({ sessionId, ticket }) => inSession(source, sessionId, async (repo, session) => {
      await cancelLanding(repo, session, ticket);
      return ok(await ticketView(repo, ticket, moving));
    }),
  );
}
