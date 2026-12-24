import { describe, expect, test } from "vitest";
import { configSchema } from "../../src/schema/config.ts";
import { MOST_LINES, MOST_PLACES } from "../../src/schema/lines.ts";

const minimal = {
  schema: 1,
  name: "Example",
  tracks: [],
  stages: [],
  commands: { test: ["cargo", "test"] },
  fingerprint: { paths: ["src"] },
  identity: { name: "a", email: "a@b" },
};

const build = { name: "build", places: 1, kinds: ["green", "build"] };

const withLines = (lines: unknown, landing?: unknown) => ({ ...minimal, commands: { ...minimal.commands, lines, ...(landing === undefined ? {} : { landing }) } });

const issuesOf = (input: unknown): string => {
  const parsed = configSchema.safeParse(input);
  if (parsed.success) return "";
  return parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("\n");
};

describe("the config's build lines", () => {
  test("are left out unless the config names them", () => {
    const config = configSchema.parse(minimal);

    expect([config.commands.lines, config.commands.landing]).toEqual([undefined, undefined]);
  });

  test("keep what the config names, and the landing's checks wait in the line whose kinds name landing, with no commands.landing", () => {
    const lines = [{ ...build, kinds: ["green", "landing"] }, { name: "lint", places: 2, kinds: ["clippy", "land"] }];

    const config = configSchema.parse(withLines(lines));

    expect([config.commands.lines, config.commands.landing]).toEqual([lines, undefined]);
  });

  test("refuse landing in two lines, as any kind", () => {
    expect(issuesOf(withLines([{ ...build, kinds: ["landing"] }, { name: "tests", places: 1, kinds: ["landing"] }]))).toContain("commands.lines: the kind landing is in two lines, build and tests; a kind waits in one line");
  });

  test("hold at most eight lines", () => {
    const kinds = ["red", "green", "clippy", "fmt", "sweep", "coverage", "land", "evidence", "other"];
    const lines = kinds.map((kind, index) => ({ name: `line-${index}`, places: 1, kinds: [kind] }));

    expect(MOST_LINES).toBe(8);
    expect(issuesOf(withLines(lines.slice(0, MOST_LINES)))).toBe("");
    expect(issuesOf(withLines(lines))).toContain(`commands.lines: commands.lines holds at most ${MOST_LINES} lines`);
  });

  test("refuse a name that is not a short word, since it becomes a folder and a word in a script", () => {
    for (const name of ["two words", "Build", "a/b", "../up", "", "-x", "x".repeat(25)]) {
      expect(issuesOf(withLines([{ ...build, name }]))).toContain("commands.lines.0.name: a line's name is a short word");
    }
    expect(issuesOf(withLines([{ ...build, name: "gpu-2" }]))).toBe("");
  });

  test("refuse places that are not a whole number from 1 to the most", () => {
    for (const places of [0, 1.5, MOST_PLACES + 1]) {
      expect(issuesOf(withLines([{ ...build, places }]))).toContain("commands.lines.0.places");
    }
    expect(issuesOf(withLines([{ ...build, places: MOST_PLACES }]))).toBe("");
  });

  test("refuse a kind the runner does not know, and a line with no kind", () => {
    expect(issuesOf(withLines([{ ...build, kinds: ["compile"] }]))).toContain("commands.lines.0.kinds.0");
    expect(issuesOf(withLines([{ ...build, kinds: [] }]))).toContain("commands.lines.0.kinds: a line names at least one kind");
  });

  test("refuse a kind in two lines, and two lines of one name, naming what is wrong", () => {
    expect(issuesOf(withLines([build, { name: "tests", places: 1, kinds: ["green"] }]))).toContain("commands.lines: the kind green is in two lines, build and tests; a kind waits in one line");
    expect(issuesOf(withLines([build, { name: "build", places: 2, kinds: ["fmt"] }]))).toContain("commands.lines: two lines are named build");
  });

  test("have no commands.landing.line: a config read with one drops it, and the landing that is left keeps what it meant", () => {
    const read = configSchema.parse({ ...minimal, commands: { ...minimal.commands, lines: [build], landing: { line: "build" } } });

    expect(read.commands.landing).toEqual({});
  });
});
