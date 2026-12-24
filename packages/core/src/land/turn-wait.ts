import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { TallyError, messageOf } from "../errors.ts";
import { WAITED_FILE, WAITING_FILE } from "./turn-line.ts";

const MS_PER_SECOND = 1000;
const WHOLE = /^\d+$/;

export interface LineWait {
  waiting: boolean;
  position: number;
  ms: number;
}

async function text(path: string): Promise<string | undefined> {
  try {
    return (await readFile(path, "utf8")).trim();
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw new TallyError(`the turn's ${path} could not be read: ${messageOf(error)}`);
  }
}

export async function lineWaitOfTurn(result: string, now: Date): Promise<LineWait> {
  const folder = `${result}.tmp`;
  const waiting = await text(join(folder, WAITING_FILE));
  if (waiting !== undefined) {
    const [since = "", position = "0"] = waiting.split(" ");
    const from = WHOLE.test(since) ? Number(since) * MS_PER_SECOND : now.getTime();
    return { waiting: true, position: WHOLE.test(position) ? Number(position) : 0, ms: Math.max(0, now.getTime() - from) };
  }
  const waited = await text(join(folder, WAITED_FILE));
  return { waiting: false, position: 0, ms: waited !== undefined && WHOLE.test(waited) ? Number(waited) * MS_PER_SECOND : 0 };
}
