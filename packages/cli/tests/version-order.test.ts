import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { STAMP_FILE, staleWarning, type BuildPlace } from "../src/build-stamp.ts";
import { versionCommand } from "../src/commands/version.ts";
import type { IO } from "../src/io.ts";
import { tmpDir } from "../../core/tests/support/tmp.ts";

const io = (): IO & { lines: string[] } => {
  const lines: string[] = [];
  return { lines, out: (line) => lines.push(line), err: () => undefined, cwd: "/", env: {}, columns: 120, isTTY: false };
};

async function placed(source: string, built: string): Promise<BuildPlace> {
  const root = await tmpDir("tally-build-");
  await mkdir(join(root, "dist"));
  await writeFile(join(root, "package.json"), JSON.stringify({ version: source }));
  await writeFile(join(root, "dist", STAMP_FILE), JSON.stringify({ version: built, builtAt: "2026-11-26T10:00:00.000Z" }));
  return { packageJson: join(root, "package.json"), dist: join(root, "dist") };
}

describe("a build of 0.9.5 against a source of 0.10.0", () => {
  test("is told apart by tally version, which exits 1, and a build of 0.10.0 agrees", async () => {
    const older = io();
    const same = io();

    expect(await versionCommand([], older, await placed("0.10.0", "0.9.5"))).toBe(1);
    expect(older.lines.at(-1)).toBe("the build is 0.9.5 and the source 0.10.0: npm run build rebuilds it");
    expect(await versionCommand([], same, await placed("0.10.0", "0.10.0"))).toBe(0);
    expect(same.lines.at(-1)).toBe("they agree");
  });

  test("warns before a command runs", async () => {
    expect(await staleWarning(await placed("0.10.0", "0.9.5"))).toBe("tally: this build is 0.9.5, built 2026-11-26T10:00:00.000Z, but its source is 0.10.0; npm run build rebuilds it");
  });
});
