export const aliveFunction: readonly string[] = [
  "tally_alive() {",
  '  kill -0 "$1" 2>/dev/null || return 1',
  '  [ -r "/proc/$1/stat" ] || return 0',
  '  tally_state="$(sed "s/.*) //" "/proc/$1/stat" 2>/dev/null | cut -d " " -f 1)"',
  '  [ "$tally_state" != Z ]',
  "}",
];
