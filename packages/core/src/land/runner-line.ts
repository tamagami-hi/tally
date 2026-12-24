import { runnerKindsOf } from "../schema/lines.ts";
import type { Repo } from "../store/records.ts";
import { LINE_UNUSABLE_EXIT, lineFolder, lineFunctions, lineState, lineTraps, type LineTiming } from "./line-shell.ts";
import { quoted } from "./quote.ts";

export interface LineBlock {
  functions: string[];
  wait: string[];
  result: string[];
}

const NONE: LineBlock = { functions: [], wait: [], result: [] };

export function lineBlock(repo: Repo, timing?: LineTiming): LineBlock {
  const lines = (repo.config.commands.lines ?? []).filter((line) => runnerKindsOf(line).length > 0);
  if (lines.length === 0) return NONE;
  const branches = lines.map((line) => `  ${runnerKindsOf(line).map(quoted).join("|")}) line_name=${quoted(line.name)}; line_places=${line.places}; line_dir=${quoted(lineFolder(repo.root, line.name))} ;;`);
  return {
    functions: [...lineState, "line_name=''", "line_places=0", "line_dir=''", "line_track=''", "line_kind=''", ...lineFunctions(timing)],
    wait: [
      "waited=''",
      'case "$kind" in',
      ...branches,
      "esac",
      'if [ -n "$line_name" ]; then',
      '  line_track="$track"; line_kind="$kind"',
      ...lineTraps.map((trap) => `  ${trap}`),
      '  line_from="$(date +%s)"',
      `  line_wait "$@" || { echo "tally: the $line_name line in $line_dir could not be joined, so the run did not start" >&2; exit ${LINE_UNUSABLE_EXIT}; }`,
      "  waited=$(( $(date +%s) - line_from ))",
      "fi",
    ],
    result: ['[ -z "$waited" ] || printf \'%s\\n\' "$waited" > "$out/waited"'],
  };
}
