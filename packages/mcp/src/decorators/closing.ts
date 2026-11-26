import { commitLogAfterRecords, keepsContextAsRecords, markRecordsCommitted } from "@tally/core";
import type { Repo } from "@tally/core";
import type { Called } from "../decorate.ts";
import { jsonText, type CallToolResult } from "../respond.ts";

const COMMITTING: ReadonlySet<string> = new Set(["records_commit", "phase_close", "cycle_close"]);

export const SESSION_CLOSE = "session_close";

export const commitsTheRecords = (tool: string): boolean => COMMITTING.has(tool);

const saidOf = (commit: string): string => `this session had committed the records, so its close committed the activity log's lines as ${commit}`;

export async function markCommitted({ source }: Called, sessionId: string): Promise<void> {
  const repo = await source.forSession(sessionId);
  if (keepsContextAsRecords(repo.config)) await markRecordsCommitted(repo, sessionId);
}

function withCommit(result: CallToolResult, commit: string): CallToolResult {
  const answer = result.structuredContent;
  if (answer === undefined || answer["recordsCommit"] !== null) return result;
  const told = { ...answer, recordsCommit: commit, records: saidOf(commit) };
  const content = result.content.map((part) => (part.type === "text" && part.text === jsonText(answer) ? { ...part, text: jsonText(told) } : part));
  return { ...result, content, structuredContent: told };
}

export async function closedAfterCommit(repo: Repo, sessionId: string, result: CallToolResult): Promise<CallToolResult> {
  const commit = await commitLogAfterRecords(repo, sessionId);
  return commit === null ? result : withCommit(result, commit);
}
