import { spawn } from "node:child_process";
import { mkdir, readFile, stat, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { cancelLanding } from "../../src/land/cancel.ts";
import { joinQueue, queueFile, type Ticket } from "../../src/land/queue.ts";
import { runningOf } from "../../src/land/running.ts";
import { writeRunner } from "../../src/land/runner.ts";
import { advance, ownerFile } from "../../src/land/turn.ts";
import type { Repo } from "../../src/store/records.ts";
import { FAST } from "../support/line-sh.ts";
import { ownGroup } from "../support/groups.ts";
import { edit } from "../support/landing.ts";
import { landing, ready, type Queued } from "../support/queue.ts";
import { LANDING_BUILD, holding, isThere, linePlaces, lineTickets, release, startRun, until, withLines, type LiveRun } from "../support/running.ts";

const LIMIT_MS = 60_000;
const MINUTE_MS = 60_000;

interface AtTurn extends Queued {
  ticket: Ticket;
}

async function atTurn(lines = true): Promise<AtTurn> {
  const q = await ready();
  const repo: Repo = lines ? withLines(q.repo, [LANDING_BUILD]) : q.repo;
  await edit(q.tree, "src/a.rs");
  const joined = await joinQueue(repo, q.session, landing(["src/a.rs"]));
  await advance(repo);
  const ticket = (await queueFile(repo).read()).tickets.find((one) => one.id === joined.id);
  if (ticket?.turn === undefined) throw new Error("the ticket did not get its turn");
  return { ...q, repo, ticket };
}

async function holder(q: AtTurn): Promise<LiveRun> {
  await writeRunner(q.repo, q.engine.tree, "engine", { timing: FAST });
  const run = startRun(q.engine.tree, ["green", "--task", "B2:T9 store", "--", ...holding(join(q.root, "held"), join(q.root, "go"))]);
  await until(() => isThere(join(q.root, "held")), "the holder to take the place");
  return run;
}

function script(path: string): { err: () => string; done: Promise<number> } {
  let err = "";
  const child = spawn("sh", [path], { detached: true });
  ownGroup(child.pid);
  child.stderr.on("data", (chunk: Buffer) => (err += chunk.toString()));
  return { err: () => err, done: new Promise((finished) => child.on("close", (code) => finished(code ?? -1))) };
}

const turnOf = (q: AtTurn): NonNullable<Ticket["turn"]> => {
  if (q.ticket.turn === undefined) throw new Error("no turn");
  return q.ticket.turn;
};

describe("the landing's turn and the build line", () => {
  test("waits for a place with its beat going, says so in running, then runs its checks in the place and gives it back", async () => {
    const q = await atTurn();
    const held = await holder(q);
    const turn = turnOf(q);

    const run = script(turn.script);
    await until(async () => (await runningOf(q.repo, q.ticket))?.startsWith("waits for the build line, position 1") === true, "running to say the turn waits");
    const beatBefore = (await stat(`${turn.result}.beat`)).mtimeMs;
    await until(async () => (await stat(`${turn.result}.beat`)).mtimeMs > beatBefore, "the turn's beat while it waits");
    await release(join(q.root, "go"));
    const code = await run.done;
    await held.done;

    expect(code).toBe(0);
    expect(await readFile(join(turn.result, "exit"), "utf8")).toBe("0\n");
    expect(Number(await readFile(join(turn.result, "waited"), "utf8"))).toBeGreaterThanOrEqual(0);
    expect(run.err()).toContain("tally: waiting for the build line, position 1; place 1 is engine's green (sh -c");
    expect([await linePlaces(q.root), await lineTickets(q.root)]).toEqual([[], []]);
  }, LIMIT_MS);

  test("a cancel while it waits leaves the line, takes no place and ends as a cancelled turn", async () => {
    const q = await atTurn();
    const held = await holder(q);
    const run = script(turnOf(q).script);
    await until(async () => (await runningOf(q.repo, q.ticket))?.startsWith("waits for the build line") === true, "the turn to wait");

    await cancelLanding(q.repo, q.session, q.ticket.id);
    const code = await run.done;
    const left = await lineTickets(q.root);
    await release(join(q.root, "go"));
    await held.done;

    expect([code, left.length]).toEqual([3, 1]);
    expect(run.err()).toContain("tally: this landing was cancelled at its turn while it waited for the build line, so nothing ran");
  }, LIMIT_MS);

  test("a turn replaced while it waits leaves the line and runs nothing", async () => {
    const q = await atTurn();
    const held = await holder(q);
    const run = script(turnOf(q).script);
    await until(async () => (await runningOf(q.repo, q.ticket))?.startsWith("waits for the build line") === true, "the turn to wait");

    await writeFile(ownerFile(q.ticket), "a-later-turn\n");
    const code = await run.done;
    const left = await lineTickets(q.root);
    await release(join(q.root, "go"));
    await held.done;

    expect([code, left.length]).toEqual([3, 1]);
    expect(run.err()).toContain("replaced by a later one while it waited for the build line");
  }, LIMIT_MS);

  test("the turn's limit does not count the time in the line", async () => {
    const q = await atTurn();
    const turn = turnOf(q);
    const later = new Date(Date.parse(turn.startedAt) + 70 * MINUTE_MS);
    await mkdir(`${turn.result}.tmp`, { recursive: true });
    await writeFile(`${turn.result}.beat`, "");
    await utimes(`${turn.result}.beat`, later, later);

    await writeFile(join(`${turn.result}.tmp`, "waited"), `${40 * 60}\n`);
    await advance(q.repo, later);
    const afterForty = (await queueFile(q.repo).read()).tickets.find((one) => one.id === q.ticket.id)?.state;
    await writeFile(join(`${turn.result}.tmp`, "waited"), `${5 * 60}\n`);
    await advance(q.repo, later);
    const afterFive = (await queueFile(q.repo).read()).tickets.find((one) => one.id === q.ticket.id);

    expect(afterForty).toBe("turn");
    expect(afterFive?.state).toBe("failed");
    expect(afterFive?.problem).toMatch(/^its turn timed out: it passed the turn's limit of 60 minutes; /);
  });

  test("a turn still waiting in the line is not timed out however long it waits", async () => {
    const q = await atTurn();
    const turn = turnOf(q);
    const later = new Date(Date.parse(turn.startedAt) + 300 * MINUTE_MS);
    await mkdir(`${turn.result}.tmp`, { recursive: true });
    await writeFile(`${turn.result}.beat`, "");
    await utimes(`${turn.result}.beat`, later, later);
    await writeFile(join(`${turn.result}.tmp`, "waiting"), `${Math.floor(Date.parse(turn.startedAt) / 1000)} 2\n`);

    await advance(q.repo, later);

    expect((await queueFile(q.repo).read()).tickets.find((one) => one.id === q.ticket.id)?.state).toBe("turn");
    expect(await runningOf(q.repo, q.ticket, later)).toBe("waits for the build line, position 2, 300 min");
  });

  test("with no landing line the turn's script holds no line and no trap", async () => {
    const q = await atTurn(false);

    const text = await readFile(turnOf(q).script, "utf8");

    expect([text.includes("line_"), text.includes("trap")]).toEqual([false, false]);
  });

  test("a line it cannot join fails the turn's checks with a result that names the folder, and runs no check", async () => {
    const q = await atTurn();
    await mkdir(join(q.root, ".temp", "tally"), { recursive: true });
    await writeFile(join(q.root, ".temp", "tally", "lines"), "not a folder\n");
    const turn = turnOf(q);

    const code = await script(turn.script).done;

    expect(code).toBe(1);
    expect([await readFile(join(turn.result, "exit"), "utf8"), await readFile(join(turn.result, "commits"), "utf8")]).toEqual(["1\n", ""]);
    expect(await readFile((await readFile(join(turn.result, "log"), "utf8")).trim(), "utf8")).toContain("tally: the build line in ");
    expect(await q.runs()).toEqual([]);
  }, LIMIT_MS);
});
