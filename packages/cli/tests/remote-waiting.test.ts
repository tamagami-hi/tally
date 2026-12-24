import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, test } from "vitest";
import { run } from "../src/run.ts";
import { serviceCli } from "../src/service-cli.ts";
import type { IO } from "../src/io.ts";
import { writeJsonAtomic } from "../../core/src/store/json.ts";
import { addRepo } from "../../core/src/repos/list.ts";
import { edit, landingFixture, type LandingFixture } from "../../core/tests/support/landing.ts";
import { sh } from "../../core/tests/support/repo.ts";
import { tmpDir } from "../../core/tests/support/tmp.ts";
import { startService, type Running } from "../../server/src/serve.ts";

interface Captured extends IO {
  lines: string[];
  errors: string[];
}

const servers: Running[] = [];

afterEach(async () => {
  while (servers.length > 0) await servers.pop()?.close();
});

function io(cwd: string, env: NodeJS.ProcessEnv): Captured {
  const captured: Captured = { lines: [], errors: [], out: (line) => captured.lines.push(line), err: (line) => captured.errors.push(line), cwd, env, columns: 120, isTTY: false };
  return captured;
}

async function service(f: LandingFixture): Promise<string> {
  const home = await tmpDir("tally-home-");
  await addRepo(home, { root: f.root, name: "alpha" });
  const running = await startService({ home, workspace: join(f.root, ".."), port: 0, host: "127.0.0.1", webDir: await tmpDir("tally-web-"), intervalMs: 50, cli: serviceCli(run, { TALLY_HOME: home }) });
  servers.push(running);
  return running.url.replace(/\/$/, "");
}

const SLOW = 40_000;

describe("tally land through the service, where run is the ticket's waiting script", () => {
  test("a landing behind another waits, runs the checks at its turn and lands", async () => {
    const f = await landingFixture("sleep 2");
    const engineTree = join(f.root, ".temp", "worktrees", "engine");
    await sh(f.root, ["worktree", "add", "-q", engineTree, "-b", "track/engine", "main"]);
    const withEngine = { ...f.repo.config, tracks: [...f.repo.config.tracks, { name: "engine", worktree: ".temp/worktrees/engine", branch: "track/engine" }] };
    await writeJsonAtomic(join(f.repo.recordsDir, "config.json"), withEngine);
    await sh(f.root, ["commit", "-q", "-am", "records: the engine track"]);
    await sh(f.tree, ["merge", "-q", "--ff-only", "main"]);
    const url = await service(f);
    await edit(engineTree, "src/e.rs");
    await edit(f.tree, "src/a.rs");
    const first = io(engineTree, { TALLY_URL: url });
    const out = io(f.root, { TALLY_URL: url });

    const ahead = run(["land", "engine", "--message", f.message, "src/e.rs"], first);
    await delay(300);
    const landed = run(["land", "data", "--message", f.message, "src/a.rs"], out);

    expect(await ahead).toBe(0);
    expect(await landed).toBe(0);
    expect(out.errors.some((line) => /^data waits in the landing queue at position [1-9]/.test(line))).toBe(true);
    expect(out.lines.at(-1)).toBe(`data landed at ${(await f.main()).slice(0, 7)}`);
    expect((await sh(f.root, ["log", "-2", "--format=%s", "main"])).split("\n")).toEqual(["feat(data): the task", "feat(data): the task"]);
  }, SLOW);

  test("a turn prepared again because main moved is run again by the waiting script, and lands", async () => {
    const f = await landingFixture("sleep 2");
    const url = await service(f);
    await edit(f.tree, "src/a.rs");
    const out = io(f.root, { TALLY_URL: url });

    const landed = run(["land", "data", "--message", f.message, "src/a.rs"], out);
    await delay(1500);
    await edit(f.root, "other.txt");
    await sh(f.root, ["add", "other.txt"]);
    await sh(f.root, ["commit", "-q", "-m", "chore: main moves"]);

    expect(await landed).toBe(0);
    expect(await f.runs()).toHaveLength(2);
    expect(await sh(f.root, ["log", "-1", "--format=%s", "main"])).toBe("feat(data): the task");
  }, SLOW);
});
