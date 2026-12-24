import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { TallyError, messageOf } from "../errors.ts";
import { cutWhole } from "../records/cut.ts";
import type { Line } from "../schema/lines.ts";
import type { Repo } from "../store/records.ts";
import { LINE_TIMING, SHOWN_COMMAND, lineFolder } from "./line-shell.ts";

export interface PlaceView {
  place: number;
  track: string;
  kind: string;
  command: string;
  since: string;
  pid?: number;
  quiet: boolean;
  ticket: string;
}

export interface LineView {
  name: string;
  places: number;
  held: PlaceView[];
  waiting: number;
  problem?: string;
}

const MS_PER_SECOND = 1000;
const PLACE_NAME = /^[1-9]\d*$/;
const BEAT = /^(\d+) ([0-9-]+)$/;

const isMissing = (error: unknown): boolean => ["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "");

async function textOf(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, "utf8");
  } catch (error: unknown) {
    if (isMissing(error)) return undefined;
    throw new TallyError(`${path} could not be read: ${messageOf(error)}`);
  }
}

async function namesIn(folder: string): Promise<string[]> {
  try {
    return (await readdir(folder)).filter((name) => !name.startsWith(".")).sort();
  } catch (error: unknown) {
    if (isMissing(error)) return [];
    throw new TallyError(`${folder} could not be read: ${messageOf(error)}`);
  }
}

interface Beat {
  at: number;
  ticket: string;
}

const beatOf = (text: string | undefined): Beat | undefined => {
  const found = BEAT.exec(text?.trim() ?? "");
  return found === null ? undefined : { at: Number(found[1]), ticket: found[2] ?? "" };
};

const isQuiet = (beat: Beat, now: Date): boolean => Math.floor(now.getTime() / MS_PER_SECOND) - beat.at > LINE_TIMING.quietSeconds;

const stamp = (seconds: string | undefined): string => {
  const at = Number(seconds?.trim());
  return Number.isFinite(at) && at > 0 ? new Date(at * MS_PER_SECOND).toISOString() : "";
};

async function placeOf(dir: string, name: string, now: Date): Promise<PlaceView | undefined> {
  const beat = beatOf(await textOf(join(dir, "places", name)));
  if (beat === undefined) return undefined;
  const ticket = join(dir, "tickets", beat.ticket);
  const field = async (file: string): Promise<string> => ((await textOf(join(ticket, file))) ?? "").replace(/\n$/, "");
  const argv = (await field("argv")).split("\0").filter((part, index, parts) => index < parts.length - 1 || part !== "");
  const pid = Number(await field("pid"));
  return {
    place: Number(name),
    track: await field("track"),
    kind: await field("kind"),
    command: cutWhole(argv.join(" ").replaceAll("\n", " "), SHOWN_COMMAND),
    since: stamp((await textOf(join(ticket, "held"))) ?? (await textOf(join(ticket, "joined")))),
    ...(Number.isInteger(pid) && pid > 0 ? { pid } : {}),
    quiet: isQuiet(beat, now),
    ticket: beat.ticket,
  };
}

async function waitingIn(dir: string, now: Date): Promise<string[]> {
  const fresh: string[] = [];
  for (const name of await namesIn(join(dir, "tickets"))) {
    if ((await textOf(join(dir, "tickets", name, "waits"))) === undefined) continue;
    const beat = beatOf(await textOf(join(dir, "tickets", name, "beat")));
    if (beat !== undefined && !isQuiet(beat, now)) fresh.push(name);
  }
  return fresh;
}

async function viewOf(repo: Pick<Repo, "root">, line: Line, now: Date): Promise<LineView & { waiters: string[] }> {
  const dir = lineFolder(repo.root, line.name);
  try {
    const held: PlaceView[] = [];
    for (const name of (await namesIn(join(dir, "places"))).filter((one) => PLACE_NAME.test(one))) {
      const place = await placeOf(dir, name, now);
      if (place !== undefined) held.push(place);
    }
    const waiters = await waitingIn(dir, now);
    return { name: line.name, places: line.places, held: held.sort((a, b) => a.place - b.place), waiting: waiters.length, waiters };
  } catch (error: unknown) {
    return { name: line.name, places: line.places, held: [], waiting: 0, waiters: [], problem: messageOf(error) };
  }
}

export async function readLines(repo: Pick<Repo, "root" | "config">, now = new Date()): Promise<LineView[] | undefined> {
  const lines = repo.config.commands.lines;
  if (lines === undefined || lines.length === 0) return undefined;
  const views = await Promise.all(lines.map((line) => viewOf(repo, line, now)));
  return views.map(({ waiters: _waiters, ...view }) => view);
}

export async function linesPrint(repo: Pick<Repo, "root" | "config">, now = new Date()): Promise<string> {
  const lines = repo.config.commands.lines ?? [];
  const views = await Promise.all(lines.map((line) => viewOf(repo, line, now)));
  return views.map((view) => [view.name, ...view.held.map((one) => `${one.place}:${one.ticket}:${one.quiet ? "quiet" : "live"}`), ...view.waiters, view.problem ?? ""].join(" ")).join("\n");
}
