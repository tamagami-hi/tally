import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { TallyError, messageOf } from "../errors.ts";
import { LANDING_KIND, type Line } from "../schema/lines.ts";
import type { Repo } from "../store/records.ts";
import { LINE_UNUSABLE_EXIT, lineFolder, lineFunctions, lineState, lineTraps, lineVariables, type LineTiming } from "./line-shell.ts";
import type { RunTests } from "./run-tests.ts";
import { landingLineOf } from "./turn-line.ts";

export const WRAPPER = "wrap.sh";
export const TO_STDERR = "-";

export function wrapperScript(dir: string, line: Line, timing?: LineTiming): string {
  return [
    "#!/bin/sh",
    "set -u",
    ...lineVariables({ dir, name: line.name, places: line.places }),
    ...lineState,
    ...lineFunctions(timing),
    'line_track="$1"; line_kind="$2"; line_waited="$3"; line_tell="$4"; shift 4',
    "if [ \"$line_tell\" != - ]; then line_told() { printf '%s\\n' \"$1\" >> \"$line_tell\"; }; fi",
    ...lineTraps,
    'line_from="$(date +%s)"',
    `line_wait "$@" || { echo "tally: the $line_name line in $line_dir could not be joined, so the command did not start" >&2; exit ${LINE_UNUSABLE_EXIT}; }`,
    "[ \"$line_waited\" = - ] || printf '%s\\n' \"$(( $(date +%s) - line_from ))\" > \"$line_waited\"",
    '"$@"',
    "line_code=$?",
    'exit "$line_code"',
    "",
  ].join("\n");
}

export interface Waiter {
  track: string;
  kind: string;
  waited?: string;
  told?: string;
  timing?: LineTiming;
}

export async function inLine(repo: Pick<Repo, "root">, line: Line, waiter: Waiter, command: readonly string[]): Promise<string[]> {
  const dir = lineFolder(repo.root, line.name);
  const path = join(dir, WRAPPER);
  const temporary = `${path}.${randomUUID().slice(0, 8)}.tmp`;
  try {
    await mkdir(dir, { recursive: true });
    await writeFile(temporary, wrapperScript(dir, line, waiter.timing));
    await rename(temporary, path);
  } catch (error: unknown) {
    await rm(temporary, { force: true }).catch(() => undefined);
    throw new TallyError(`the ${line.name} line's folder ${dir} could not be written: ${messageOf(error)}`);
  }
  return ["sh", path, waiter.track, waiter.kind, waiter.waited ?? TO_STDERR, waiter.told ?? TO_STDERR, ...command];
}

export function linedTests(repo: Repo, track: string, runTests: RunTests, timing?: LineTiming): RunTests {
  const line = landingLineOf(repo);
  if (line === undefined) return runTests;
  return async (cwd, command, env, label) => {
    const wrapped = await inLine(repo, line, { track, kind: LANDING_KIND, ...(timing === undefined ? {} : { timing }) }, command);
    try {
      await runTests(cwd, wrapped, env, label);
    } catch (error: unknown) {
      if (error instanceof TallyError) throw new TallyError(error.message.replace(wrapped.join(" "), command.join(" ")));
      throw error;
    }
  };
}
