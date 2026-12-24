import { z } from "zod";
import { KINDS_AND_WORDS } from "./kinds.ts";

export const MOST_LINES = 8;
export const MOST_PLACES = 16;
export const MOST_LINE_NAME = 24;
export const LANDING_KIND = "landing";

const SHORT_WORD = new RegExp(`^[a-z0-9][a-z0-9-]{0,${MOST_LINE_NAME - 1}}$`);

export const lineSchema = z.object({
  name: z.string().regex(SHORT_WORD, `a line's name is a short word: lower-case letters, digits and -, at most ${MOST_LINE_NAME}, not beginning with -`),
  places: z.number().int().min(1).max(MOST_PLACES),
  kinds: z.array(z.enum([...KINDS_AND_WORDS, LANDING_KIND])).min(1, "a line names at least one kind"),
});

export type Line = z.infer<typeof lineSchema>;

function twiceIn(lines: readonly Line[], context: z.core.$RefinementCtx<Line[]>): void {
  const named = new Set<string>();
  const holder = new Map<string, string>();
  for (const line of lines) {
    if (named.has(line.name)) context.addIssue({ code: "custom", message: `two lines are named ${line.name}` });
    named.add(line.name);
    for (const kind of line.kinds) {
      const first = holder.get(kind);
      if (first !== undefined && first !== line.name) context.addIssue({ code: "custom", message: `the kind ${kind} is in two lines, ${first} and ${line.name}; a kind waits in one line` });
      if (first === undefined) holder.set(kind, line.name);
    }
  }
}

export const linesSchema = z.array(lineSchema).max(MOST_LINES, `commands.lines holds at most ${MOST_LINES} lines`).superRefine(twiceIn);

export const lineOfKind = (lines: readonly Line[] | undefined, kind: string): Line | undefined => (lines ?? []).find((line) => line.kinds.some((one) => one === kind));

export const runnerKindsOf = (line: Line): string[] => line.kinds.filter((kind) => kind !== LANDING_KIND);
