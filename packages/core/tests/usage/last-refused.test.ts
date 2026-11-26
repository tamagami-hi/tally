import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { USAGE_FILE, Usage, readUsage } from "../../src/usage/counts.ts";
import { readJson } from "../../src/store/json.ts";
import { tmpDir } from "../support/tmp.ts";

const DAY_ONE = new Date("2026-11-20T09:00:00.000Z");
const LATER = new Date("2026-11-20T10:00:00.000Z");

const tally = z.record(z.string(), z.number().int().nonnegative());
const countIn095 = z.looseObject({ calls: z.number(), refused: z.number(), cut: z.number(), invalid: z.number(), first: z.string(), last: z.string(), days: z.number(), lastDay: z.string(), by: tally, via: tally, repos: tally });
const fileIn095 = z.looseObject({ schema: z.literal(1), since: z.string(), versions: z.array(z.looseObject({ version: z.string(), since: z.string() })), tools: z.record(z.string(), countIn095) });

async function fresh(): Promise<{ usage: Usage; path: string }> {
  const path = join(await tmpDir("tally-usage-"), USAGE_FILE);
  return { usage: await Usage.open(path, "0.10.0", DAY_ONE), path };
}

describe("the latest refusal of each tool", () => {
  it("is kept with when it came and its first 200 characters, replaced by a later one and left by an answer", async () => {
    const { usage } = await fresh();

    usage.count({ tool: "lock_acquire", outcome: "refused", by: "track", refusal: "x".repeat(250) }, DAY_ONE);
    usage.count({ tool: "lock_acquire", outcome: "refused", by: "track", refusal: "'evidence' is held by a" }, LATER);
    usage.count({ tool: "lock_acquire", outcome: "answered", by: "track" }, LATER);
    usage.count({ tool: "board_get", outcome: "refused", by: "none", refusal: "y".repeat(250) }, DAY_ONE);

    expect(usage.snapshot().tools["lock_acquire"]?.lastRefused).toEqual({ at: LATER.toISOString(), text: "'evidence' is held by a" });
    expect(usage.snapshot().tools["board_get"]?.lastRefused).toEqual({ at: DAY_ONE.toISOString(), text: "y".repeat(200) });
  });

  it("is not kept for a call the schema refused, which has its own count", async () => {
    const { usage } = await fresh();

    usage.count({ tool: "task_claim", outcome: "invalid", by: "none", refusal: "Invalid arguments for tool task_claim" }, DAY_ONE);

    expect(usage.snapshot().tools["task_claim"]?.lastRefused).toBeUndefined();
  });

  it("leaves a count file 0.9.5 wrote readable as before, and the file this build writes readable by 0.9.5's schema", async () => {
    const { usage, path } = await fresh();
    const count = { calls: 2, refused: 1, cut: 0, invalid: 0, first: DAY_ONE.toISOString(), last: DAY_ONE.toISOString(), days: 1, lastDay: "2026-11-20", by: { track: 2 }, via: {}, repos: {} };
    const older = join(await tmpDir("tally-usage-"), USAGE_FILE);
    await writeFile(older, JSON.stringify({ schema: 1, since: DAY_ONE.toISOString(), versions: [{ version: "0.9.5", since: DAY_ONE.toISOString() }], tools: { lock_acquire: count } }));
    usage.count({ tool: "lock_acquire", outcome: "refused", by: "track", refusal: "held" }, DAY_ONE);
    await usage.flush();

    expect((await readUsage(older)).tools["lock_acquire"]).toEqual(count);
    expect((await readJson(path, fileIn095)).tools["lock_acquire"]).toMatchObject({ calls: 1, refused: 1, lastRefused: { at: DAY_ONE.toISOString(), text: "held" } });
  });
});
