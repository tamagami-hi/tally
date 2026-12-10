import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { run } from "../src/run.ts";
import type { IO } from "../src/io.ts";
import { readBuildlog } from "../../core/src/records/buildlog.ts";
import { makeTracked } from "../../core/tests/support/tracked.ts";

function io(cwd: string): IO & { lines: string[]; errors: string[] } {
  const captured = { lines: [] as string[], errors: [] as string[], out: (line: string) => captured.lines.push(line), err: (line: string) => captured.errors.push(line), cwd, env: {}, columns: 120, isTTY: false };
  return captured;
}

describe("tally buildlog append --amend", () => {
  test("adds to the milestone's section without a title or a date, and keeps the section's", async () => {
    const { repo, root } = await makeTracked();
    const console = io(root);
    await writeFile(join(root, "first.md"), "The pages came first.\n");
    await writeFile(join(root, "more.md"), "Then the last one.\n");
    await run(["buildlog", "append", "--group", "web", "--milestone", "M2", "--title", "The pages", "--date", "2026-12-01", "--file", "first.md", "--commit", "aaa1111"], console);

    expect(await run(["buildlog", "append", "--amend", "--group", "web", "--milestone", "M2", "--file", "more.md", "--commit", "aaa1111", "--commit", "bbb2222"], console)).toBe(0);

    expect(console.lines.at(-1)).toBe("web build log: M2. The pages, 2026-12-01, amended");
    expect((await readBuildlog(repo)).entries).toEqual([{ group: "web", milestone: "M2", title: "The pages", date: "2026-12-01", markdown: "The pages came first.\n\nThen the last one.", commits: ["aaa1111", "bbb2222"] }]);
  });

  test("with --amend needs only --group and --milestone, and without it still needs all five", async () => {
    const { root } = await makeTracked();
    const console = io(root);

    expect(await run(["buildlog", "append", "--amend", "--group", "web"], console)).toBe(2);
    expect(console.errors.at(-1)).toContain("buildlog append --amend needs --group and --milestone");
    expect(await run(["buildlog", "append", "--group", "web", "--milestone", "M2", "--file", "x.md"], console)).toBe(2);
  });
});
