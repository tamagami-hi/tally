import { z } from "zod";
import { TallyError, contextPack, getSession, isOperator, isUnconfirmed, readDecisions, standingNow, writeClaudeView } from "@tally/core";
import { LIMIT, latest } from "../filters.ts";
import { ok } from "../respond.ts";
import { WHERE, inSession, reading, type RepoSource } from "../source.ts";
import type { ToolHost } from "../decorate.ts";

export function registerDocTools(server: ToolHost, source: RepoSource): void {
  server.registerTool(
    "decision_list",
    { description: "The decisions in force and the replaced rows, narrowed by group, ids, and `limit` (the most recent of each). An operator records one with decision_record or the command line; one recorded so and not yet confirmed has `unconfirmed: true`, and `unconfirmed: true` keeps only those.", inputSchema: { group: z.string().optional(), ids: z.array(z.string()).optional(), unconfirmed: z.boolean().optional(), limit: LIMIT, ...WHERE } },
    ({ group, ids, unconfirmed, limit, sessionId, repo: name }) => reading(source, { sessionId, repo: name }, async (repo) => {
      const file = await readDecisions(repo);
      const keep = <T extends { group: string; id: string }>(rows: T[]): T[] => latest(rows.filter((r) => (group === undefined || r.group === group) && (ids === undefined || ids.includes(r.id))), limit);
      const marked = file.decisions.filter((one) => unconfirmed !== true || isUnconfirmed(one)).map((one) => (isUnconfirmed(one) ? { ...one, unconfirmed: true } : one));
      return ok({ decisions: keep(marked), replaced: keep(file.replaced) });
    }),
  );
  server.registerTool(
    "views_claude",
    { description: "The standing block CLAUDE.md carries between its tally:standing markers, computed from the records now; with write (operator session only) it is written into the repository's CLAUDE.md.", inputSchema: { sessionId: z.string(), write: z.boolean().default(false) } },
    ({ sessionId, write }) => inSession(source, sessionId, async (repo, session) => {
      if (write && !isOperator(repo, session)) throw new TallyError("only an operator session writes CLAUDE.md");
      const block = await standingNow(repo);
      const result = write ? await writeClaudeView(repo) : await writeClaudeView(repo, { check: true });
      return ok({ ...result, block }, block);
    }),
  );
  server.registerTool(
    "context_pack",
    { description: "What a session at a level reads at its start, assembled now from the records: project (rules, milestones, sessions, locks), track (its tasks and hand-off), milestone (its tasks and evidence counts), task (the task, its evidence and reviews, the hand-off).", inputSchema: { level: z.enum(["project", "track", "milestone", "task"]), track: z.string().optional(), milestone: z.string().optional(), task: z.string().optional(), ...WHERE } },
    ({ level, track, milestone, task, sessionId, repo: name }) => reading(source, { sessionId, repo: name }, async (repo) => {
      const session = level === "track" && track === undefined && sessionId !== undefined ? await getSession(repo, sessionId) : undefined;
      const pack = await contextPack(repo, { level, ...(track === undefined ? {} : { track }), ...(milestone === undefined ? {} : { milestone }), ...(task === undefined ? {} : { task }), ...(session === undefined ? {} : { session }) });
      return ok(pack, pack.text);
    }),
  );
}
