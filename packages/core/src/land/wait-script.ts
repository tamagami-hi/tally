import { join } from "node:path";
import { quoted } from "./runner.ts";

export const LANDING_FOLDER = ".temp/tally/landing";
export const QUIET_LIMIT_SECONDS = 120;
export const SERVICE_STOPPED_EXIT = 3;

export interface TicketFiles {
  script: string;
  state: string;
  alive: string;
  end: string;
}

export function ticketFiles(worktree: string, id: string): TicketFiles {
  const base = join(worktree, LANDING_FOLDER, id);
  return { script: `${base}.wait.sh`, state: `${base}.state`, alive: `${base}.alive`, end: `${base}.end` };
}

export interface WaitScriptInput {
  ticket: string;
  files: TicketFiles;
  limitSeconds?: number;
}

const quietLine = (ticket: string, seconds: number): string => `tally: the service has not moved ticket ${ticket} for ${seconds >= 60 && seconds % 60 === 0 ? `${seconds / 60} minutes` : `${seconds} seconds`}, so this script stops waiting; call land_wait with ticket ${ticket} to see where it stands`;

export function waitScript({ ticket, files, limitSeconds = QUIET_LIMIT_SECONDS }: WaitScriptInput): string {
  return [
    "#!/bin/sh",
    "set -u",
    `state=${quoted(files.state)}`,
    `alive=${quoted(files.alive)}`,
    `end=${quoted(files.end)}`,
    `limit=${limitSeconds}`,
    "ran=''",
    "said=''",
    "beat=''",
    'since="$(date +%s)"',
    "while :; do",
    '  if [ -f "$end" ]; then',
    '    code="$(sed -n 1p "$end")"',
    "    sed -n '2,$p' \"$end\"",
    '    case "$code" in 0|1|2) exit "$code" ;; *) exit 1 ;; esac',
    "  fi",
    '  now="$(date +%s)"',
    '  heard="$(cat "$alive" 2>/dev/null || true)"',
    '  if [ "$heard" != "$beat" ]; then beat="$heard"; since="$now"; fi',
    `  if [ $((now - since)) -ge "$limit" ]; then echo ${quoted(quietLine(ticket, limitSeconds))} >&2; exit ${SERVICE_STOPPED_EXIT}; fi`,
    "  what=''; script=''; line=''",
    '  if [ -f "$state" ]; then { IFS= read -r what; IFS= read -r script; IFS= read -r line; } < "$state"; fi',
    '  if [ -n "$line" ] && [ "$line" != "$said" ]; then printf \'%s\\n\' "$line"; said="$line"; fi',
    '  if [ "$what" = turn ] && [ -n "$script" ] && [ "$script" != "$ran" ]; then',
    '    ran="$script"',
    '    sh "$script"',
    '    since="$(date +%s)"',
    '    beat="$(cat "$alive" 2>/dev/null || true)"',
    "  fi",
    "  sleep 1",
    "done",
    "",
  ].join("\n");
}
