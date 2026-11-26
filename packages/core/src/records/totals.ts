import { stripVTControlCharacters } from "node:util";
import type { OwnTotals } from "../schema/config.ts";

type Totals = Record<"passed" | "failed" | "ignored", number>;

type Compiled = readonly (readonly [keyof Totals, RegExp])[];

const COUNTED: readonly (keyof Totals)[] = ["passed", "failed", "ignored"];
const WHOLE_NUMBER = /^\d+$/;
const NOTHING: Totals = { passed: 0, failed: 0, ignored: 0 };

const RUNNERS: readonly { lines: RegExp; ignored: readonly string[] }[] = [
  { lines: /\d+ passed; \d+ failed; \d+ ignored/g, ignored: ["ignored"] },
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

export function summarize(output: string, own: readonly OwnTotals[] = []): Record<string, number> | undefined {
  const text = stripVTControlCharacters(output);
  const builtIn = RUNNERS.flatMap(({ lines, ignored }) => [...text.matchAll(lines)].map(([line]) => tallied(line, ignored)));
  const patterns = compiled(own);
  const theirs = patterns.length === 0 ? [] : text.split(/\r?\n/).flatMap((line) => ownLine(line, patterns));
  const found = [...builtIn, ...theirs];
  return found.length === 0 ? undefined : found.reduce(added, NOTHING);
}
