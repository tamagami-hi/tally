import { describe, expect, test } from "vitest";
import { Usage, usagePathOf } from "../../core/src/usage/counts.ts";
import { tmpDir } from "../../core/tests/support/tmp.ts";
import { makeTracked } from "../../core/tests/support/tracked.ts";
import type { IO } from "../src/io.ts";
import { run } from "../src/run.ts";

const AT = new Date("2026-11-26T09:00:00.000Z");
const WHY = "'<name>' is held by a (session <session>, track data) since 2026-11-26T08:00:00.000Z: B2";

function io(cwd: string, env: NodeJS.ProcessEnv): IO & { lines: string[] } {
  const lines: string[] = [];
  return { lines, out: (line) => lines.push(line), err: () => undefined, cwd, env, columns: 120, isTTY: false };
}

describe("tally usage and the latest refusal", () => {
  test("--json carries each tool's lastRefused, and the table does not print it", async () => {
    const { repo, root } = await makeTracked();
    const usage = await Usage.open(usagePathOf({ stateDir: repo.stateDir }), "0.10.0", AT);
    usage.count({ tool: "lock_acquire", outcome: "refused", by: "track", repo: repo.name, refusal: WHY }, AT);
    await usage.flush();
    const home = await tmpDir("tally-home-");
    const asJson = io(root, { TALLY_HOME: home });
    const asTable = io(root, { TALLY_HOME: home });

    await run(["usage", "--json"], asJson);
    await run(["usage"], asTable);

    expect(JSON.parse(asJson.lines.join("\n")).tools[0]).toMatchObject({ name: "lock_acquire", lastRefused: { at: AT.toISOString(), text: WHY } });
    expect(asTable.lines.join("\n")).not.toContain("held by");
  });
});
