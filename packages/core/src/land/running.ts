import { open, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { Repo } from "../store/records.ts";
import type { Ticket } from "./queue.ts";
import { LOGS } from "./runner.ts";
import { landingLineOf } from "./turn-line.ts";
import { lineWaitOfTurn } from "./turn-wait.ts";

const TAIL_BYTES = 64 * 1024;
const MS_PER_MINUTE = 60_000;
const CHECK_LINE = /^-- check (.+)$/gm;

export const turnLogPath = (repo: Pick<Repo, "root">, track: string, name: string): string => join(repo.root, LOGS, track, `land-${name}.log`);

const isThere = (path: string): Promise<boolean> => stat(path).then(() => true, () => false);

async function finishedCommits(result: string): Promise<number> {
  for (const folder of [result, `${result}.tmp`]) {
    const text = await readFile(join(folder, "commits"), "utf8").catch(() => undefined);
    if (text !== undefined) return text.split("\n").filter((line) => line !== "").length;
  }
  return 0;
}

async function tailOf(path: string): Promise<string> {
  const file = await open(path, "r").catch(() => undefined);
  if (file === undefined) return "";
  try {
    const { size } = await file.stat();
    const length = Math.min(size, TAIL_BYTES);
    const buffer = Buffer.alloc(length);
    await file.read(buffer, 0, length, size - length);
    return buffer.toString("utf8");
  } finally {
    await file.close();
  }
}

const lastCheck = (log: string): string | undefined => [...log.matchAll(CHECK_LINE)].at(-1)?.[1]?.trim();

export async function runningOf(repo: Pick<Repo, "root" | "config">, ticket: Ticket, now = new Date()): Promise<string | undefined> {
  const { turn } = ticket;
  if (ticket.state !== "turn" || turn === undefined) return undefined;
  const minutes = `${Math.max(0, Math.floor((now.getTime() - Date.parse(turn.startedAt)) / MS_PER_MINUTE))} min`;
  if (!(await isThere(`${turn.result}.beat`))) return `its script has not started, ${minutes}`;
  const line = await lineWaitOfTurn(turn.result, now);
  if (line.waiting) return `waits for the ${landingLineOf(repo)?.name ?? "build"} line${line.position > 0 ? `, position ${line.position}` : ""}, ${minutes}`;
  const total = (turn.checked ?? turn.commits).length;
  const at = Math.min((await finishedCommits(turn.result)) + 1, total);
  const check = lastCheck(await tailOf(turnLogPath(repo, ticket.track, turn.name)));
  return `commit ${at} of ${total}${check === undefined ? "" : `, check ${check}`}, ${minutes}`;
}
