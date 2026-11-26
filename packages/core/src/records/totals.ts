import { stripVTControlCharacters } from "node:util";
import { runInNewContext } from "node:vm";
import type { OwnTotals } from "../schema/config.ts";

type Totals = Record<"passed" | "failed" | "ignored", number>;

type Compiled = readonly (readonly [keyof Totals, RegExp])[];

export interface Summarized {
  summary?: Record<string, number>;
  stopped?: string;
}

export const MOST_OWN_LINE = 2_000;
export const OWN_TOTALS_MS = 500;
export const OWN_TOTALS_STOPPED = `the config's commands.totals patterns were stopped after ${OWN_TOTALS_MS} ms on this output and counted nothing`;

const TIMED_OUT = "ERR_SCRIPT_EXECUTION_TIMEOUT";
const COUNTED: readonly (keyof Totals)[] = ["passed", "failed", "ignored"];
const WHOLE_NUMBER = /^\d+$/;
const NOTHING: Totals = { passed: 0, failed: 0, ignored: 0 };

const RUNNERS: readonly { lines: RegExp; ignored: readonly string[] }[] = [
  { lines: /\b\d+ passed; \d+ failed; \d+ ignored/g, ignored: ["ignored"] },
  { lines: /^[ \t]*Tests[ \t]+\d.*$/gm, ignored: ["skipped", "todo"] },
  { lines: /^=* *(?:\d+ [a-z]+(?:, )?)+ in \d[\d.]*s\b/gm, ignored: ["skipped", "xfailed"] },
];

const count = (line: string, word: string): number => Number(new RegExp(`\\b(\\d+) ${word}\\b`).exec(line)?.[1] ?? 0);

function tallied(line: string, ignored: readonly string[]): Totals {
  return { passed: count(line, "passed"), failed: count(line, "failed"), ignored: ignored.reduce((sum, word) => sum + count(line, word), 0) };
}

const added = (sum: Totals, each: Totals): Totals => ({ passed: sum.passed + each.passed, failed: sum.failed + each.failed, ignored: sum.ignored + each.ignored });

const compiled = (own: readonly OwnTotals[]): Compiled => own.flatMap((entry) => COUNTED.flatMap((key) => {
  const pattern = entry[key];
  return pattern === undefined ? [] : [[key, new RegExp(pattern)] as const];
}));

function ownLine(line: string, patterns: Compiled): Totals[] {
  return patterns.flatMap(([key, pattern]) => {
    const number = pattern.exec(line)?.[1];
    return number === undefined || !WHOLE_NUMBER.test(number) ? [] : [{ ...NOTHING, [key]: Number(number) }];
  });
}

const ownLines = (text: string, patterns: Compiled): Totals[] => text.split(/\r?\n/).filter((line) => line.length <= MOST_OWN_LINE).flatMap((line) => ownLine(line, patterns));

const isTimedOut = (error: unknown): boolean => typeof error === "object" && error !== null && (error as { code?: unknown }).code === TIMED_OUT;

function bounded(text: string, patterns: Compiled): Totals[] | undefined {
  try {
    return runInNewContext("count()", { count: () => ownLines(text, patterns) }, { timeout: OWN_TOTALS_MS }) as Totals[];
  } catch (error: unknown) {
    if (isTimedOut(error)) return undefined;
    throw error;
  }
}

export function totalsOf(output: string, own: readonly OwnTotals[] = []): Summarized {
  const text = stripVTControlCharacters(output);
  const builtIn = RUNNERS.flatMap(({ lines, ignored }) => [...text.matchAll(lines)].map(([line]) => tallied(line, ignored)));
  const patterns = compiled(own);
  const theirs = patterns.length === 0 ? [] : bounded(text, patterns);
  const found = [...builtIn, ...(theirs ?? [])];
  const stopped = theirs === undefined ? { stopped: OWN_TOTALS_STOPPED } : {};
  return { ...(found.length === 0 ? {} : { summary: found.reduce(added, NOTHING) }), ...stopped };
}

export const summarize = (output: string, own: readonly OwnTotals[] = []): Record<string, number> | undefined => totalsOf(output, own).summary;
