import { randomUUID } from "node:crypto";
import { chmod, mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { messageOf } from "../errors.ts";
import type { Repo } from "../store/records.ts";
import { isActive, queueFile, ticketView, type Ticket, type TicketView } from "./queue.ts";
import { ticketFiles, waitScript } from "./wait-script.ts";

export const END_CODES = { landed: 0, failed: 1, cancelled: 2 } as const;

const isThere = (path: string): Promise<boolean> => stat(path).then(() => true, () => false);

async function written(path: string, text: string, mode?: number): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID().slice(0, 8)}.tmp`;
  await writeFile(temporary, text);
  if (mode !== undefined) await chmod(temporary, mode);
  await rename(temporary, path);
}

const commitsSaid = (count: number): string => `${count} commit${count === 1 ? "" : "s"}`;

const aheadSaid = (one: TicketView["ahead"][number]): string => `${one.track} (${one.agent}) ${one.state === "turn" ? `at its turn${one.running === undefined ? "" : `, ${one.running}`}` : "queued"}`;

export function stateLine(view: TicketView): string {
  if (view.state === "turn") return `tally: ticket ${view.ticket} has its turn; its checks run now${view.note === undefined ? "" : `; ${view.note}`}`;
  if (view.ahead.length === 0) return `tally: ticket ${view.ticket} is next in the landing queue`;
  return `tally: ticket ${view.ticket} waits in the landing queue behind ${view.ahead.length}: ${view.ahead.map(aheadSaid).join("; ")}`;
}

export function endText(ticket: Ticket): string | undefined {
  if (ticket.state === "landed") {
    const landed = ticket.landed;
    const lines = [`tally: landed at ${landed?.head ?? "?"}: ${commitsSaid(landed?.commits.length ?? 0)}`, ...(landed?.recording === undefined ? [] : [`tally: ${landed.recording}`]), ...(ticket.note === undefined ? [] : [`tally: ${ticket.note}`])];
    return `${END_CODES.landed}\n${lines.join("\n")}\n`;
  }
  if (ticket.state === "failed") return `${END_CODES.failed}\ntally: the landing failed: ${ticket.problem ?? "no reason was kept"}\n`;
  if (ticket.state === "cancelled") return `${END_CODES.cancelled}\ntally: the landing was cancelled${ticket.note === undefined ? "" : `: ${ticket.note}`}\n`;
  return undefined;
}

async function activeFiles(repo: Repo, ticket: Ticket, now: Date): Promise<void> {
  const files = ticketFiles(ticket.worktree, ticket.id);
  if (!(await isThere(files.script))) await written(files.script, waitScript({ ticket: ticket.id, files }), 0o755);
  const view = await ticketView(repo, ticket.id, true, now);
  const text = `${view.state}\n${ticket.turn?.script ?? "-"}\n${stateLine(view)}\n`;
  if ((await readFile(files.state, "utf8").catch(() => undefined)) !== text) await written(files.state, text);
  await written(files.alive, now.toISOString());
}

export const RECORDING_WAIT_MS = 30_000;

export function awaitsRecording(ticket: Ticket, now: Date): boolean {
  if (ticket.state !== "landed" || (ticket.landed?.commits.length ?? 0) === 0 || ticket.landed?.recording !== undefined || ticket.landed?.fromTrailers === true) return false;
  return now.getTime() - Date.parse(ticket.endedAt ?? ticket.since) < RECORDING_WAIT_MS;
}

async function endedFiles(ticket: Ticket, now: Date): Promise<void> {
  const files = ticketFiles(ticket.worktree, ticket.id);
  const text = endText(ticket);
  if (text === undefined || awaitsRecording(ticket, now) || !(await isThere(files.script)) || (await isThere(files.end))) return;
  await written(files.end, text);
}

export async function writeTicketFiles(repo: Repo, now = new Date()): Promise<string[]> {
  let tickets: Ticket[];
  try {
    tickets = (await queueFile(repo).read()).tickets;
  } catch (error: unknown) {
    return [`the landing queue could not be read to write its tickets' files: ${messageOf(error)}`];
  }
  const problems: string[] = [];
  for (const ticket of tickets) {
    if (!(await isThere(ticket.worktree))) continue;
    try {
      await (isActive(ticket) ? activeFiles(repo, ticket, now) : endedFiles(ticket, now));
    } catch (error: unknown) {
      problems.push(`the files of landing ticket ${ticket.id} in ${ticket.worktree} could not be written: ${messageOf(error)}`);
    }
  }
  return problems;
}
