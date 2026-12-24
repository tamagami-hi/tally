import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { run } from "../src/run.ts";
import type { IO } from "../src/io.ts";
import { addDecision, readDecisions } from "../../core/src/records/decisions.ts";
import { writeJsonAtomic } from "../../core/src/store/json.ts";
import type { Repo } from "../../core/src/store/records.ts";
import { makeTracked } from "../../core/tests/support/tracked.ts";

function io(cwd: string): IO & { lines: string[]; errors: string[] } {
  const captured = { lines: [] as string[], errors: [] as string[], out: (line: string) => captured.lines.push(line), err: (line: string) => captured.errors.push(line), cwd, env: {}, columns: 120, isTTY: false };
  return captured;
}

const held = (repo: Repo, group: string, id: string) => addDecision(repo, { id, group, text: `about ${id}`, since: "2026-11-01", status: "in force" }, { operator: true });

const ADD = (id: string, group: string): string[] => ["decision", "add", id, "--group", group, "--text", "**New.**", "--since", "the operator", "--status", "in force", "--operator"];

describe("tally decision add with an id another group holds", () => {
  test("is refused with decision_record's sentence, and writes nothing", async () => {
    const { repo, root } = await makeTracked();
    await held(repo, "platform", "API-11");
    const console = io(root);

    expect(await run(ADD("api-11", "plans"), console)).toBe(1);

    expect(console.errors.at(-1)).toBe("API-11 is already a decision of platform; the next free id is API-12");
    expect((await readDecisions(repo)).decisions.map((one) => [one.group, one.id])).toEqual([["platform", "API-11"]]);
  });

  test("an id held twice already is still replaced within its own group", async () => {
    const { repo, root } = await makeTracked();
    await held(repo, "platform", "API-11");
    await repoWithTwin(repo);
    const console = io(root);

    expect(await run(["decision", "replace", "API-11", "--group", "plans", "--text", "**Replaced.**", "--since", "the operator", "--status", "in force", "--why", "changed", "--operator"], console)).toBe(0);

    expect((await readDecisions(repo)).decisions.map((one) => [one.group, one.id, one.text])).toEqual([["platform", "API-11", "about API-11"], ["plans", "API-11", "**Replaced.**"]]);
  });
});

async function repoWithTwin(repo: Repo): Promise<void> {
  const file = await readDecisions(repo);
  await writeJsonAtomic(join(repo.recordsDir, "decisions.json"), { ...file, decisions: [...file.decisions, { ...file.decisions[0]!, group: "plans" }] });
}
