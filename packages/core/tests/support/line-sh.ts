import { execFile } from "node:child_process";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { lineFunctions, lineState, steadyRounds, type LineTiming } from "../../src/land/line-shell.ts";
import { quoted } from "../../src/land/runner.ts";
import { tmpDir } from "./tmp.ts";

export const FAST: LineTiming = { beatSeconds: 1, quietSeconds: 5, pollSeconds: 1 };

export interface Ran {
  code: number;
  out: string;
  err: string;
}

export interface LineBench {
  lib: string;
  dir: string;
  places: number;
}

export async function lineBench(places = 1, timing: LineTiming = FAST): Promise<LineBench> {
  const root = await tmpDir("tally-line-");
  const lib = join(root, "line.sh");
  await writeFile(lib, `${["set -u", ...lineState, ...lineFunctions(timing)].join("\n")}\n`);
  return { lib, dir: join(root, "lines", "build"), places };
}

export interface Who {
  ticket?: string;
  track?: string;
  kind?: string;
  round?: number;
}

export function step(bench: LineBench, who: Who, code: string, args: readonly string[] = []): Promise<Ran> {
  const vars = [
    `line_dir=${quoted(bench.dir)}`,
    "line_name=build",
    `line_places=${bench.places}`,
    `line_track=${quoted(who.track ?? "api")}`,
    `line_kind=${quoted(who.kind ?? "green")}`,
  ];
  const script = [`. ${quoted(bench.lib)}`, ...vars, ...(who.ticket === undefined ? [] : [`line_ticket=${quoted(who.ticket)}`]), ...(who.round === undefined ? [] : [`line_round_no=${who.round}`]), code].join("\n");
  return new Promise((done) => {
    execFile("sh", ["-c", script, "step", ...args], (error, stdout, stderr) => {
      const exit = error === null ? 0 : typeof error.code === "number" ? error.code : 1;
      done({ code: exit, out: String(stdout), err: String(stderr) });
    });
  });
}

export async function joined(bench: LineBench, who: Who = {}, command: readonly string[] = ["cargo", "test"]): Promise<string> {
  const ran = await step(bench, who, 'line_join "$@" && printf %s "$line_ticket"', command);
  if (ran.code !== 0) throw new Error(`line_join failed: ${ran.err}`);
  return ran.out;
}

export const nowSeconds = (): number => Math.floor(Date.now() / 1000);

export async function seenSteady(bench: LineBench, waiter: string, ticket: string, round = 1, timing: LineTiming = FAST): Promise<void> {
  const beat = (await readFile(join(bench.dir, "tickets", ticket, "beat"), "utf8")).trim().split(" ")[0] ?? "";
  await mkdir(join(bench.dir, "tickets", waiter, "seen"), { recursive: true });
  await writeFile(join(bench.dir, "tickets", waiter, "seen", ticket), `${beat} ${steadyRounds(timing)} ${round}\n`);
}

export async function beatAt(bench: LineBench, ticket: string, seconds: number): Promise<void> {
  await writeFile(join(bench.dir, "tickets", ticket, "beat"), `${seconds} ${ticket}\n`);
}

export async function holderOf(bench: LineBench, place: number): Promise<string | undefined> {
  const text = await readFile(join(bench.dir, "places", String(place)), "utf8").catch(() => undefined);
  return text?.trim().split(" ")[1];
}

export async function placeNames(bench: LineBench): Promise<string[]> {
  await mkdir(join(bench.dir, "places"), { recursive: true });
  return (await readdir(join(bench.dir, "places"))).sort();
}

export async function ticketNames(bench: LineBench): Promise<string[]> {
  return (await readdir(join(bench.dir, "tickets")).catch(() => [])).sort();
}
