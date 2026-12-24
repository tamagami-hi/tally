import { execFileSync, spawn } from "node:child_process";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { lineFunctions, lineState, lineTraps, type LineTiming } from "../../src/land/line-shell.ts";
import { quoted } from "../../src/land/runner.ts";
import { ownGroup } from "./groups.ts";
import { boundedWait } from "./running.ts";
import { tmpDir } from "./tmp.ts";

export const SLEEPY: LineTiming = { beatSeconds: 1, quietSeconds: 5, pollSeconds: 1, lateSeconds: 2 };

export interface LineProc {
  name: string;
  pid: number;
  took: string;
  go: string;
  rounds: () => Promise<number>;
  done: Promise<number | null>;
}

export interface Hall {
  root: string;
  dir: string;
  lib: string;
}

export async function hall(timing: LineTiming = SLEEPY): Promise<Hall> {
  const root = await tmpDir("tally-hall-");
  const lib = join(root, "line.sh");
  await writeFile(lib, `${["set -u", ...lineState, ...lineFunctions(timing)].join("\n")}\n`);
  return { root, dir: join(root, "lines", "build"), lib };
}

export function lineScript(at: Hall, name: string): string {
  const took = join(at.root, `${name}.took`);
  const go = join(at.root, `${name}.go`);
  const rounds = join(at.root, `${name}.rounds`);
  const said = join(at.root, `${name}.said`);
  return [
    `exec 2>> ${quoted(said)}`,
    `. ${quoted(at.lib)}`,
    `line_dir=${quoted(at.dir)}; line_name=build; line_places=1; line_track=${quoted(name)}; line_kind=green`,
    `line_still() { printf 'r\\n' >> ${quoted(rounds)}; return 0; }`,
    ...lineTraps,
    "line_wait sh -c work || exit 1",
    `: > ${quoted(took)}`,
    boundedWait(go, "0.1"),
  ].join("\n");
}

export function lineProc(at: Hall, name: string): LineProc {
  const took = join(at.root, `${name}.took`);
  const go = join(at.root, `${name}.go`);
  const rounds = join(at.root, `${name}.rounds`);
  const child = spawn("sh", ["-c", lineScript(at, name)], { detached: true, stdio: "ignore" });
  ownGroup(child.pid);
  return {
    name,
    pid: child.pid ?? 0,
    took,
    go,
    rounds: async () => (await readFile(rounds, "utf8").catch(() => "")).split("\n").filter((line) => line !== "").length,
    done: new Promise((finished) => child.on("exit", (code) => finished(code))),
  };
}

export const saidBy = (at: Hall, name: string): Promise<string> => readFile(join(at.root, `${name}.said`), "utf8").catch(() => "");

export interface Member {
  pid: number;
  ppid: number;
  args: string;
}

export function membersOf(group: number): Member[] {
  const listed = execFileSync("ps", ["-eo", "pid=,ppid=,pgid=,args="], { encoding: "utf8" });
  return listed.split("\n").map((line) => line.trim().split(/\s+/)).filter((parts) => Number(parts[2]) === group).map((parts) => ({ pid: Number(parts[0]), ppid: Number(parts[1]), args: parts.slice(3).join(" ") }));
}

export const ticketsIn = async (at: Hall): Promise<string[]> => (await readdir(join(at.dir, "tickets")).catch(() => [])).sort();

export const holderOfPlace = async (at: Hall): Promise<string | undefined> => (await readFile(join(at.dir, "places", "1"), "utf8").catch(() => undefined))?.trim().split(" ")[1];

export async function ticketOf(at: Hall, track: string): Promise<string | undefined> {
  for (const ticket of await ticketsIn(at)) {
    if ((await readFile(join(at.dir, "tickets", ticket, "track"), "utf8").catch(() => "")).trim() === track) return ticket;
  }
  return undefined;
}

export const signalGroup = (proc: LineProc, signal: NodeJS.Signals): void => {
  process.kill(-proc.pid, signal);
};
