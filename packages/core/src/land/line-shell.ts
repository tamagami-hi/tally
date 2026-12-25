import { join } from "node:path";
import { TallyError } from "../errors.ts";
import { aliveFunction } from "./alive.ts";
import { quoted } from "./quote.ts";

export const LINES_FOLDER = ".temp/tally/lines";
export const SHOWN_COMMAND = 80;
export const LINE_UNUSABLE_EXIT = 2;

export interface LineTiming {
  beatSeconds: number;
  quietSeconds: number;
  pollSeconds: number;
}

export const LINE_TIMING: LineTiming = { beatSeconds: 5, quietSeconds: 30, pollSeconds: 2 };

export const steadyRounds = ({ beatSeconds, pollSeconds }: Pick<LineTiming, "beatSeconds" | "pollSeconds">): number => Math.ceil((beatSeconds + pollSeconds) / pollSeconds) + 1;

export function assertTiming({ beatSeconds, quietSeconds }: LineTiming): void {
  if (quietSeconds <= beatSeconds) throw new TallyError(`a line's quiet limit (${quietSeconds} s) must be longer than its beat (${beatSeconds} s), or a live beat would look quiet between two writes`);
}

export const lineFolder = (root: string, name: string): string => join(root, LINES_FOLDER, name);

const CUT_COMMAND = [
  'function lead(c) { if (c < "\\300") return 0; if (c < "\\340") return 2; if (c < "\\360") return 3; return 4 }',
  "{ s = $0; if (length(s) <= most) { print s; next }",
  "  s = substr(s, 1, most); k = 0",
  "  while (k < length(s) && k < 4) {",
  '    c = substr(s, length(s) - k, 1)',
  '    if (c >= "\\200" && c < "\\300") { k++; continue }',
  '    if (c >= "\\300" && lead(c) != k + 1) s = substr(s, 1, length(s) - k - 1)',
  "    break",
  "  }",
  "  print s }",
].join("\n");

const reading = [
  "line_now() { date +%s; }",
  "line_read() {",
  "  line_at=''; line_who=''",
  '  [ -r "$1" ] || return 1',
  '  read -r line_at line_who < "$1" 2>/dev/null || return 1',
  '  case "$line_at" in ""|*[!0-9]*) return 1 ;; esac',
  '  case "$line_who" in ""|*[!0-9-]*) return 1 ;; esac',
  "}",
];

const quietness = (timing: LineTiming): string[] => [
  "line_seen() {",
  '  [ -n "$line_round_no" ] || return 1',
  '  line_f="$line_dir/tickets/$line_ticket/seen/$1"',
  "  line_s_at=''; line_s_count=0; line_s_round=''",
  '  [ -r "$line_f" ] && read -r line_s_at line_s_count line_s_round < "$line_f" 2>/dev/null',
  '  case "$line_s_count" in ""|*[!0-9]*) line_s_count=0 ;; esac',
  '  if [ "$line_s_at" != "$2" ]; then line_s_count=1',
  '  elif [ "$line_s_round" = "$line_round_no" ]; then :',
  '  elif [ "$line_s_round" = "$((line_round_no - 1))" ]; then line_s_count=$((line_s_count + 1))',
  "  else line_s_count=1",
  "  fi",
  '  if [ "$line_s_at" != "$2" ] || [ "$line_s_round" != "$line_round_no" ]; then printf \'%s %s %s\\n\' "$2" "$line_s_count" "$line_round_no" > "$line_f" 2>/dev/null || return 1; fi',
  `  [ "$line_s_count" -ge ${steadyRounds(timing)} ]`,
  "}",
  "line_quiet() {",
  '  line_read "$1" || return 0',
  '  line_seen "$line_who" "$line_at" || return 1',
  `  [ $(( $(line_now) - line_at )) -gt ${timing.quietSeconds} ]`,
  "}",
];

const joining = [
  "line_beat() {",
  '  [ -d "$line_dir/tickets/$line_ticket" ] || return 1',
  '  printf \'%s %s\\n\' "$(line_now)" "$line_ticket" > "$line_dir/tickets/$line_ticket/beat.tmp" 2>/dev/null && mv -f "$line_dir/tickets/$line_ticket/beat.tmp" "$line_dir/tickets/$line_ticket/beat" 2>/dev/null',
  "}",
  "line_next() {",
  '  line_last="$(ls "$line_dir/tickets" 2>/dev/null | sort | tail -n 1)"',
  '  line_seq="${line_last%%-*}"',
  '  case "$line_seq" in ""|*[!0-9]*) line_seq=0 ;; esac',
  '  line_seq="${line_seq#"${line_seq%%[!0]*}"}"',
  '  printf \'%09d-%s-%s\' "$(( ${line_seq:-0} + 1 ))" "$(line_now)" "$$"',
  "}",
  "line_join() {",
  '  mkdir -p "$line_dir/tickets" "$line_dir/places" || return 1',
  "  line_ticket=''; line_tries=0",
  '  while [ -z "$line_ticket" ]; do',
  '    line_id="$(line_next)"',
  '    if mkdir "$line_dir/tickets/$line_id" 2>/dev/null; then line_ticket="$line_id"; fi',
  "    line_tries=$((line_tries + 1))",
  '    [ -n "$line_ticket" ] || [ "$line_tries" -lt 20 ] || { echo "tally: no ticket could be made in $line_dir/tickets" >&2; return 1; }',
  "  done",
  '  line_t="$line_dir/tickets/$line_ticket"',
  '  printf \'%s\\n\' "$line_track" > "$line_t/track" && printf \'%s\\n\' "$line_kind" > "$line_t/kind" && printf \'%s\\0\' "$@" > "$line_t/argv" && printf \'%s\\n\' "$$" > "$line_t/pid" && printf \'%s\\n\' "$(line_now)" > "$line_t/joined" || return 1',
  '  mkdir "$line_t/seen" || return 1',
  "  line_beat || return 1",
  '  : > "$line_t/waits"',
  "}",
];

const beating = ({ beatSeconds }: LineTiming): string[] => [
  "line_beating() {",
  '  [ -z "$line_beater" ] || kill "$line_beater" 2>/dev/null',
  `  ( while tally_alive $$; do line_beat; sleep ${beatSeconds}; done ) >/dev/null 2>&1 &`,
  "  line_beater=$!",
  "}",
];

const sweeping = [
  "line_sweep() {",
  '  for line_t in "$line_dir"/tickets/*; do',
  '    [ -f "$line_t/beat" ] || continue',
  '    [ "${line_t##*/}" != "$line_ticket" ] || continue',
  '    line_quiet "$line_t/beat" && rm -rf "$line_t"',
  "  done",
  '  for line_p in "$line_dir"/places/.seized-* "$line_dir"/places/.back-*; do',
  '    [ -L "$line_p" ] || continue',
  '    line_s="${line_p##*/}"; line_s="${line_s#.seized-}"; line_s="${line_s#.back-}"; line_s="${line_s%-*}"',
  '    [ -d "$line_dir/tickets/$line_s" ] || rm -f "$line_p"',
  "  done",
  "}",
  "line_position() {",
  "  line_pos=0; line_i=0",
  '  for line_t in "$line_dir"/tickets/*; do',
  '    [ -e "$line_t/waits" ] || continue',
  "    line_i=$((line_i + 1))",
  '    if [ "${line_t##*/}" = "$line_ticket" ]; then line_pos="$line_i"; return 0; fi',
  "  done",
  "}",
];

const placing = [
  "line_absent() { ! [ -L \"$1\" ] && ! [ -e \"$1\" ]; }",
  'line_claim() { ln -s "../tickets/$line_ticket/beat" "$line_dir/places/$1" 2>/dev/null; }',
  'line_seize() { mv -f "$line_dir/places/$1" "$line_dir/places/.seized-$line_ticket-$1" 2>/dev/null; }',
  "line_put() {",
  '  ln -s "../tickets/$1/beat" "$line_dir/places/$2" 2>/dev/null && return 0',
  "  line_k=1",
  '  while [ "$line_k" -le "$line_places" ]; do',
  '    if line_absent "$line_dir/places/$line_k" && ln -s "../tickets/$1/beat" "$line_dir/places/$line_k" 2>/dev/null; then return 0; fi',
  "    line_k=$((line_k + 1))",
  "  done",
  "  return 1",
  "}",
  "line_inspect() {",
  '  line_s="$line_dir/places/.seized-$line_ticket-$1"',
  '  if line_quiet "$line_s"; then',
  '    if line_read "$line_s" && line_quiet "$line_dir/tickets/$line_who/beat"; then rm -rf "$line_dir/tickets/$line_who"; fi',
  '    rm -f "$line_s"',
  "    return 0",
  "  fi",
  '  line_read "$line_s"; line_back="$line_who"',
  '  rm -f "$line_s"',
  '  line_put "$line_back" "$1"',
  "  return 1",
  "}",
  'line_free() { line_seize "$1" && line_inspect "$1"; }',
  "line_took() {",
  '  line_place="$1"',
  '  printf \'%s\\n\' "$(line_now)" > "$line_dir/tickets/$line_ticket/held"',
  '  rm -f "$line_dir/tickets/$line_ticket/waits"',
  "}",
  "line_try() {",
  "  line_n=1",
  '  while [ "$line_n" -le "$line_places" ]; do',
  '    line_p="$line_dir/places/$line_n"',
  '    if line_absent "$line_p"; then line_claim "$line_n" && { line_took "$line_n"; return 0; }',
  '    elif line_quiet "$line_p"; then line_free "$line_n" && line_claim "$line_n" && { line_took "$line_n"; return 0; }',
  "    fi",
  "    line_n=$((line_n + 1))",
  "  done",
  "  return 1",
  "}",
];

const releasing = [
  "line_release() {",
  '  [ -n "$line_ticket" ] || return 0',
  '  for line_p in "$line_dir"/places/*; do',
  '    [ -L "$line_p" ] || continue',
  '    line_read "$line_p" || continue',
  '    [ "$line_who" = "$line_ticket" ] || continue',
  '    line_n="${line_p##*/}"; line_b="$line_dir/places/.back-$line_ticket-$line_n"',
  '    mv -f "$line_p" "$line_b" 2>/dev/null || continue',
  '    if line_read "$line_b" && [ "$line_who" != "$line_ticket" ]; then line_put "$line_who" "$line_n"; fi',
  '    rm -f "$line_b"',
  "  done",
  '  rm -rf "$line_dir/tickets/$line_ticket"',
  "  line_ticket=''",
  "}",
  "line_end() {",
  '  [ -z "$line_beater" ] || kill "$line_beater" 2>/dev/null',
  "  line_beater=''",
  "  line_release",
  "}",
];

const saying = [
  "line_told() { printf '%s\\n' \"$1\" >&2; }",
  "line_still() { return 0; }",
  "line_about() {",
  '  line_t="$line_dir/tickets/$1"',
  '  line_since="$(cat "$line_t/held" 2>/dev/null || cat "$line_t/joined" 2>/dev/null)"',
  '  case "$line_since" in ""|*[!0-9]*) line_since="$(line_now)" ;; esac',
  `  line_shown="$(tr '\\000\\n' '  ' < "$line_t/argv" 2>/dev/null | sed 's/ *$//' | LC_ALL=C awk -v most=${SHOWN_COMMAND} ${quoted(CUT_COMMAND)})"`,
  `  printf "%s's %s (%s), %s min" "$(cat "$line_t/track" 2>/dev/null)" "$(cat "$line_t/kind" 2>/dev/null)" "$line_shown" "$(( ($(line_now) - line_since) / 60 ))"`,
  "}",
  "line_say() {",
  '  line_key="$line_pos"; line_text="tally: waiting for the $line_name line, position $line_pos"',
  "  line_n=1",
  '  while [ "$line_n" -le "$line_places" ]; do',
  '    if line_read "$line_dir/places/$line_n" && [ -d "$line_dir/tickets/$line_who" ]; then',
  '      line_key="$line_key $line_n:$line_who"',
  '      line_text="$line_text; place $line_n is $(line_about "$line_who")"',
  "    fi",
  "    line_n=$((line_n + 1))",
  "  done",
  '  [ "$line_key" = "$line_said" ] && return 0',
  '  line_said="$line_key"',
  '  line_told "$line_text"',
  "}",
];

const waiting = (timing: LineTiming): string[] => [
  "line_wait() {",
  "  line_said=''",
  '  line_join "$@" || return 1',
  "  line_beating",
  "  line_round_no=0; line_counted_at=''; line_slept=0",
  "  while :; do",
  '    line_started="$(line_now)"',
  `    if [ -n "$line_counted_at" ] && [ "$line_started" -lt "$line_counted_at" ]; then line_counted_at=$((line_started - ${timing.pollSeconds})); fi`,
  `    if [ -z "$line_counted_at" ] || { [ $(( line_started - line_counted_at )) -ge ${timing.pollSeconds} ] && [ "$line_slept" -ge ${timing.pollSeconds} ]; }; then line_round_no=$((line_round_no + 1)); line_counted_at="$line_started"; fi`,
  '    if ! [ -d "$line_dir/tickets/$line_ticket" ]; then line_join "$@" || return 1; line_beating; fi',
  "    line_still || { line_end; return 2; }",
  "    line_sweep",
  "    line_position",
  '    if [ "$line_pos" = 1 ] && line_try; then return 0; fi',
  "    line_say",
  '    line_slept_from="$(line_now)"',
  `    sleep ${timing.pollSeconds}`,
  '    line_slept=$(( $(line_now) - line_slept_from ))',
  "  done",
  "}",
];

export function lineFunctions(timing: LineTiming = LINE_TIMING): string[] {
  assertTiming(timing);
  return [...aliveFunction, ...reading, ...quietness(timing), ...joining, ...beating(timing), ...sweeping, ...placing, ...releasing, ...saying, ...waiting(timing)];
}

export interface LineSetting {
  dir: string;
  name: string;
  places: number;
}

export const lineVariables = ({ dir, name, places }: LineSetting): string[] => [`line_dir=${quoted(dir)}`, `line_name=${quoted(name)}`, `line_places=${places}`];

export const lineState: readonly string[] = ["line_ticket=''", "line_beater=''", "line_place=''", "line_pos=0", "line_said=''", "line_who=''", "line_at=''", "line_round_no=''", "line_counted_at=''"];

export const lineTraps: readonly string[] = ["trap 'line_end' EXIT", "trap 'exit 130' INT", "trap 'exit 143' TERM", "trap 'exit 129' HUP"];
