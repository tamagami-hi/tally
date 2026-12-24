import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { run } from "../src/run.ts";
import { serviceCli } from "../src/service-cli.ts";
import type { IO } from "../src/io.ts";
import { addRepo } from "../../core/src/repos/list.ts";
import { Records, type Repo } from "../../core/src/store/records.ts";
import { edit, landingFixture } from "../../core/tests/support/landing.ts";
import { sh } from "../../core/tests/support/repo.ts";
import { tmpDir } from "../../core/tests/support/tmp.ts";
import { makeTracked } from "../../core/tests/support/tracked.ts";
import { startService, type Running } from "../../server/src/serve.ts";

interface Captured extends IO {
  lines: string[];
  errors: string[];
}

const servers: Running[] = [];

afterEach(async () => {
  while (servers.length > 0) await servers.pop()?.close();
});

function io(cwd: string, env: NodeJS.ProcessEnv = {}): Captured {
  const captured: Captured = { lines: [], errors: [], out: (line) => captured.lines.push(line), err: (line) => captured.errors.push(line), cwd, env, columns: 120, isTTY: false };
  return captured;
}

const quiet = async <T>(body: () => Promise<T>): Promise<T> => {
  const written = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  try {
    return await body();
  } finally {
    written.mockRestore();
  }
};

const REFUSED = "'t9' is not planned in A1; did you mean 't9 the fix'? Its tasks: 't9 the fix'; give add: true to add it as a new task";

async function planned(repo: Repo, root: string): Promise<void> {
  await new Records(repo).update((ledger) => ({ ledger: { ...ledger, milestones: [{ id: "A1", stage: "A", name: "reader", track: "data", weight: 1, tasks: [{ id: "t9 the fix", track: "data", status: "planned", also: [] }] }] }, message: "planned" }));
  await sh(root, ["add", "-A"]);
  await sh(root, ["commit", "-q", "-m", "records: plan"]);
}

const taskIds = async (repo: Repo): Promise<string[]> => (await new Records(repo).readLedger()).milestones[0]?.tasks.map((task) => task.id) ?? [];

describe("tally task land on a task the milestone does not have", () => {
  test("is refused, and --add adds it", async () => {
    const { repo, root } = await makeTracked();
    const head = await sh(root, ["rev-parse", "--short=7", "HEAD"]);
    const console = io(root);

    expect(await run(["task", "land", "B2", "4", head], console)).toBe(1);
    expect(await run(["task", "land", "B2", "6 a follow-up", head, "--track", "data", "--add"], console)).toBe(0);

    expect(console.errors.join("\n")).toContain("'4' is not planned in B2; did you mean '4 manifest'?");
    expect(console.errors.join("\n")).toContain("; give add: true to add it as a new task");
    expect(await taskIds(repo)).toContain("6 a follow-up");
    expect(await taskIds(repo)).not.toContain("4");
  });
});

describe("tally land on a task the milestone does not have", () => {
  test("is refused before anything is committed, and --add lands and adds it", async () => {
    const f = await landingFixture("true");
    await planned(f.repo, f.root);
    await edit(f.tree, "src/new.rs");
    const before = await f.head();
    const console = io(f.root);

    expect(await quiet(() => run(["land", "data", "--message", ".temp/message.txt", "--milestone", "A1", "--task", "t9", "src/new.rs"], console))).toBe(1);
    expect(console.errors.join("\n")).toContain(REFUSED);
    expect(await f.head()).toBe(before);

    expect(await quiet(() => run(["land", "data", "--message", ".temp/message.txt", "--milestone", "A1", "--task", "t9", "--add", "src/new.rs"], console))).toBe(0);
    expect(await taskIds(f.repo)).toEqual(["t9 the fix", "t9"]);
  });

  test("through the service, is refused at the join, and --add lands and adds it", async () => {
    const f = await landingFixture("true");
    await planned(f.repo, f.root);
    const home = await tmpDir("tally-home-");
    await addRepo(home, { root: f.root, name: "alpha" });
    const running = await startService({ home, workspace: join(f.root, ".."), port: 0, host: "127.0.0.1", webDir: await tmpDir("tally-web-"), intervalMs: 50, cli: serviceCli(run, { TALLY_HOME: home }) });
    servers.push(running);
    const out = io(f.root, { TALLY_URL: running.url.replace(/\/$/, "") });
    await edit(f.tree, "src/a.rs");

    expect(await run(["land", "data", "--message", f.message, "--milestone", "A1", "--task", "t9", "src/a.rs"], out)).toBe(1);
    expect(out.errors.join("\n")).toContain(REFUSED);
    expect(await run(["land", "data", "--message", f.message, "--milestone", "A1", "--task", "t9", "--add", "src/a.rs"], out)).toBe(0);

    expect(await taskIds(f.repo)).toEqual(["t9 the fix", "t9"]);
  });
});

describe("tally land on a milestone the ledger does not have", () => {
  test("is refused before anything is committed, directly and through the service", async () => {
    const f = await landingFixture("true");
    await planned(f.repo, f.root);
    await edit(f.tree, "src/new.rs");
    const before = await f.head();
    const direct = io(f.root);

    expect(await quiet(() => run(["land", "data", "--message", ".temp/message.txt", "--milestone", "M9", "--task", "t9", "--add", "src/new.rs"], direct))).toBe(1);
    expect(direct.errors.join("\n")).toContain("no milestone 'M9'; known: A1");
    expect(await f.head()).toBe(before);

    const home = await tmpDir("tally-home-");
    await addRepo(home, { root: f.root, name: "alpha" });
    const running = await startService({ home, workspace: join(f.root, ".."), port: 0, host: "127.0.0.1", webDir: await tmpDir("tally-web-"), intervalMs: 50, cli: serviceCli(run, { TALLY_HOME: home }) });
    servers.push(running);
    const remote = io(f.root, { TALLY_URL: running.url.replace(/\/$/, "") });

    expect(await run(["land", "data", "--message", f.message, "--milestone", "M9", "--task", "t9", "src/new.rs"], remote)).toBe(1);
    expect(remote.errors.join("\n")).toContain("no milestone 'M9'; known: A1");
    expect(await f.head()).toBe(before);
  });
});

describe("tally task plan --move", () => {
  test("moves a named task of another track to --track, and without it leaves the task where it is", async () => {
    const { repo, root } = await makeTracked();
    const console = io(root);

    expect(await run(["task", "plan", "B2", "--track", "engine", "5 transcoder"], console)).toBe(0);
    const kept = (await new Records(repo).readLedger()).milestones[0]?.tasks.find((task) => task.id === "5 transcoder")?.track;
    expect(await run(["task", "plan", "B2", "--track", "engine", "--move", "5 transcoder"], console)).toBe(0);

    expect(kept).toBe("data");
    expect(console.lines).toContain("B2: planned 0 new task(s); moved 5 transcoder to track engine");
    expect((await new Records(repo).readLedger()).milestones[0]?.tasks.find((task) => task.id === "5 transcoder")?.track).toBe("engine");
  });
});
