import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { Usage, USAGE_FILE } from "../../core/src/usage/counts.ts";
import { tmpDir } from "../../core/tests/support/tmp.ts";
import { compareVersions } from "../src/meta.ts";

describe("tally's versions in order", () => {
  test("0.10.0 is newer than 0.9.5, compared as numbers and not as text", () => {
    expect(compareVersions("0.10.0", "0.9.5")).toBeGreaterThan(0);
    expect(compareVersions("0.9.5", "0.10.0")).toBeLessThan(0);
    expect(["0.10.0", "0.9.5", "0.2.0", "0.9.0"].sort(compareVersions)).toEqual(["0.2.0", "0.9.0", "0.9.5", "0.10.0"]);
  });

  test("the count lists 0.10.0 after the 0.9.5 that served before it", async () => {
    const path = join(await tmpDir("tally-usage-"), USAGE_FILE);
    const first = await Usage.open(path, "0.9.5", new Date("2026-11-26T08:00:00.000Z"));
    first.count({ tool: "board_get", outcome: "answered", by: "none" });
    await first.flush();

    const next = await Usage.open(path, "0.10.0", new Date("2026-11-26T12:00:00.000Z"));

    expect(next.snapshot().versions.map((one) => one.version)).toEqual(["0.9.5", "0.10.0"]);
  });
});
