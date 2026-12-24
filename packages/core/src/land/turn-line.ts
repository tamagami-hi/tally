import { LANDING_KIND, lineOfKind, type Line } from "../schema/lines.ts";
import type { Track } from "../schema/config.ts";
import type { Repo } from "../store/records.ts";
import { lineFolder, lineFunctions, lineState, lineTraps, lineVariables, type LineTiming } from "./line-shell.ts";
import { quoted } from "./quote.ts";

export const WAITING_FILE = "waiting";
export const WAITED_FILE = "waited";

export const landingLineOf = (repo: Pick<Repo, "config">): Line | undefined => lineOfKind(repo.config.commands.lines, LANDING_KIND);

export function turnLineFunctions(repo: Repo, timing?: LineTiming): string[] {
  const line = landingLineOf(repo);
  if (line === undefined) return [];
  return [...lineVariables({ dir: lineFolder(repo.root, line.name), name: line.name, places: line.places }), ...lineState, ...lineFunctions(timing)];
}

const stopped = (exit: number): string[] => [
  'if [ "$line_rc" -eq 2 ]; then',
  '  kill "$beater" 2>/dev/null',
  `  if cancelled; then echo "tally: this landing was cancelled at its turn while it waited for the $line_name line, so nothing ran" | tee -a "$log" >&2; exit ${exit}; fi`,
  `  echo "tally: this turn was replaced by a later one while it waited for the $line_name line, so nothing ran; call land_wait" | tee -a "$log" >&2; exit ${exit}`,
  "fi",
];

const unusable: readonly string[] = [
  'if [ "$line_rc" -ne 0 ]; then',
  '  echo "tally: the $line_name line in $line_dir could not be joined, so no check ran" | tee -a "$log" >&2',
  '  kill "$beater" 2>/dev/null',
  '  : > "$out/commits"; printf \'1\\n\' > "$out/exit"; printf \'%s\\n\' "$log" > "$out/log"; mv "$out" "$final"; exit 1',
  "fi",
];

export function turnLineWait(repo: Repo, track: Track, stoppedExit: number): string[] {
  if (landingLineOf(repo) === undefined) return [];
  const command = track.test ?? repo.config.commands.test;
  return [
    `line_track=${quoted(track.name)}; line_kind=${LANDING_KIND}`,
    "line_still() { ! cancelled && owns; }",
    `line_told() { printf '%s\\n' "$1" | tee -a "$log" >&2; printf '%s %s\\n' "$line_from" "$line_pos" > "$out/${WAITING_FILE}.tmp" && mv -f "$out/${WAITING_FILE}.tmp" "$out/${WAITING_FILE}"; }`,
    ...lineTraps,
    'line_from="$(date +%s)"',
    `printf '%s 0\\n' "$line_from" > "$out/${WAITING_FILE}"`,
    `line_wait ${command.map(quoted).join(" ")}`,
    "line_rc=$?",
    `if [ "$line_rc" -eq 0 ]; then printf '%s\\n' "$(( $(date +%s) - line_from ))" > "$out/${WAITED_FILE}.tmp" && mv -f "$out/${WAITED_FILE}.tmp" "$out/${WAITED_FILE}"; fi`,
    `rm -f "$out/${WAITING_FILE}"`,
    ...stopped(stoppedExit),
    ...unusable,
  ];
}
