import type { CallToolResult } from "./respond.ts";

const SESSION_ID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const SESSION = "<session>";
const MOST_DEPTH = 4;

const escaped = (text: string): string => text.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");

function stringsIn(value: unknown, depth = 0): string[] {
  if (typeof value === "string") return value === "" ? [] : [value];
  if (depth >= MOST_DEPTH || typeof value !== "object" || value === null) return [];
  return Object.values(value).flatMap((inner) => stringsIn(inner, depth + 1));
}

const givenStrings = (args: Readonly<Record<string, unknown>>): [string, string][] => Object.entries(args).flatMap(([key, value]) => stringsIn(value).map((text): [string, string] => [key, text]));

const byLength = (a: [string, string], b: [string, string]): number => b[1].length - a[1].length;

export function refusalText(result: CallToolResult, args: Readonly<Record<string, unknown>>): string {
  const text = result.content.map((part) => (part.type === "text" ? part.text : "")).join("\n");
  const named = givenStrings(args).sort(byLength).reduce((said, [key, value]) => said.replace(new RegExp(`(?<![\\w-])${escaped(value)}(?![\\w-])`, "g"), `<${key}>`), text);
  return named.replace(SESSION_ID, SESSION);
}
