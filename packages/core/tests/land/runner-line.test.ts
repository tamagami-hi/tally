import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { RESULTS, RUNNER, runnerScript } from "../../src/land/runner.ts";
import { nowSeconds } from "../support/line-sh.ts";
import { BUILD, holding, isThere, lineTickets, lined, release, results, startRun, until } from "../support/running.ts";

const LIMIT_MS = 60_000;
const TASK = ["--task", "B2:4 manifest"];

describe("the runner and the build line", () => {
  test("with no line in the config, the runner holds no line, no trap and no waited, says nothing more, and leaves the result 0.14.3 left", async () => {
    const { repo, tree } = await lined(undefined);

    const ran = await startRun(tree, ["green", ...TASK, "--", "sh", "-c", "echo hello"]).done;

    const script = await readFile(join(tree, RUNNER), "utf8");
    expect([script.includes("line_"), script.includes("trap"), script.includes("waited")]).toEqual([false, false, false]);
    expect(runnerScript(repo, tree, "data")).toBe(script);
    expect(ran.err).toMatch(/^tally: green exited 0; the log is \S+; the result is \S+\n$/);
    const [result] = await results(tree);
    expect(Object.keys(result ?? {}).filter((name) => name !== "id").sort()).toEqual(["argv", "cwd", "dirty", "exit", "head", "kind", "log", "note", "scope", "seconds", "started", "task"]);
  });

  test("with one place, a second run of a listed kind waits for the first, says who holds the place, and records the seconds it waited apart from its own", async () => {
    const { tree, other, root } = await lined([BUILD]);
    const first = startRun(tree, ["green", ...TASK, "--", ...holding(join(root, "first-ran"), join(root, "first-go"))]);
    await until(() => isThere(join(root, "first-ran")), "the first run to start");

    const second = startRun(other, ["build", "--task", "B2:T9 store", "--", "sh", "-c", ": > ../../../second-ran"]);
    await until(() => second.err().includes("waiting for the build line"), "the second run to wait");
    const [, waiter] = await lineTickets(root);
    await until(() => nowSeconds() >= Number(waiter?.split("-")[1]) + 2, "two seconds in the line");
    const before = await isThere(join(root, "second-ran"));
    await release(join(root, "first-go"));
    const ends = [await first.done, await second.done];

    expect(before).toBe(false);
    expect(ends.map((end) => end.code)).toEqual([0, 0]);
    expect(second.err()).toContain("tally: waiting for the build line, position 1; place 1 is data's green (sh -c : > ");
    const [kept] = await results(other);
    expect(Number(kept?.["waited"])).toBeGreaterThanOrEqual(2);
    expect(Number(kept?.["seconds"])).toBeLessThan(Number(kept?.["waited"]));
    expect(await lineTickets(root)).toEqual([]);
  }, LIMIT_MS);

  test("a kind no line names starts at once while the line is full, and writes no waited", async () => {
    const { tree, other, root } = await lined([BUILD]);
    const holder = startRun(tree, ["green", ...TASK, "--", ...holding(join(root, "held"), join(root, "go"))]);
    await until(() => isThere(join(root, "held")), "the holder to start");

    const quick = await startRun(other, ["fmt", "--task", "B2:T9 store", "--", "true"]).done;
    const stillHeld = !(await isThere(join(root, "go")));
    await release(join(root, "go"));
    await holder.done;

    expect([quick.code, stillHeld, quick.err.includes("waiting")]).toEqual([0, true, false]);
    expect(Object.hasOwn((await results(other))[0] ?? {}, "waited")).toBe(false);
  }, LIMIT_MS);

  test("with two places, two runs hold a place at once", async () => {
    const { tree, other, root } = await lined([{ ...BUILD, places: 2 }]);

    const runs = [startRun(tree, ["green", ...TASK, "--", ...holding(join(root, "a"), join(root, "go"))]), startRun(other, ["green", "--task", "B2:T9 store", "--", ...holding(join(root, "b"), join(root, "go"))])];
    await until(async () => (await isThere(join(root, "a"))) && (await isThere(join(root, "b"))), "both runs to start");
    await release(join(root, "go"));

    expect((await Promise.all(runs.map((run) => run.done))).map((end) => end.code)).toEqual([0, 0]);
  }, LIMIT_MS);

  test("three waiters are served oldest first", async () => {
    const { tree, other, root } = await lined([BUILD]);
    const holder = startRun(tree, ["green", ...TASK, "--", ...holding(join(root, "held"), join(root, "go"))]);
    await until(() => isThere(join(root, "held")), "the holder to start");
    const waiters = [];
    for (const name of ["one", "two", "three"]) {
      const count = (await lineTickets(root)).length;
      waiters.push(startRun(other, ["build", "--task", "B2:T9 store", "--", "sh", "-c", `echo ${name} >> ../../../order`]));
      await until(async () => (await lineTickets(root)).length > count, `${name} to join`);
    }

    await release(join(root, "go"));
    await Promise.all([holder.done, ...waiters.map((run) => run.done)]);

    expect(await readFile(join(root, "order"), "utf8")).toBe("one\ntwo\nthree\n");
  }, LIMIT_MS);

  test("a trial's runner, which asks for a task, waits in the line as well", async () => {
    const { repo, tree } = await lined([BUILD]);

    expect(runnerScript(repo, tree, "data", { requireTask: true })).toContain("  'green'|'build') line_name='build'; line_places=1;");
  });

  test("leaves no partial result while it waits", async () => {
    const { tree, other, root } = await lined([BUILD]);
    const holder = startRun(tree, ["green", ...TASK, "--", ...holding(join(root, "held"), join(root, "go"))]);
    await until(() => isThere(join(root, "held")), "the holder to start");
    const waiter = startRun(other, ["green", "--task", "B2:T9 store", "--", "true"]);
    await until(() => waiter.err().includes("waiting for the build line"), "the waiter to wait");

    const partial = await readdir(join(other, RESULTS)).catch(() => []);
    await release(join(root, "go"));
    await Promise.all([holder.done, waiter.done]);

    expect(partial).toEqual([]);
  }, LIMIT_MS);

  test("two lines do not hold each other up: a run of the second line's kind runs while the first line is full", async () => {
    const { tree, other, root } = await lined([BUILD, { name: "lint", places: 1, kinds: ["clippy"] }]);
    const holder = startRun(tree, ["green", ...TASK, "--", ...holding(join(root, "held"), join(root, "go"))]);
    await until(() => isThere(join(root, "held")), "the holder to take the build line's place");

    const lint = startRun(other, ["clippy", "--task", "B2:T9 store", "--", "true"]);
    let ended = false;
    void lint.done.then(() => (ended = true));
    await until(() => ended || lint.err().includes("waiting"), "the lint run to end or to wait");
    const waitedBehindTheBuild = lint.err().includes("waiting");
    await release(join(root, "go"));
    const [linted] = await Promise.all([lint.done, holder.done]);

    expect([waitedBehindTheBuild, linted.code]).toEqual([false, 0]);
    expect(await lineTickets(root, "lint")).toEqual([]);
  }, LIMIT_MS);

  test("holds no branch for landing, the landing's own checks, and with only a landing line it holds no line at all", async () => {
    const { repo, tree } = await lined([{ name: "build", places: 1, kinds: ["green", "land", "landing"] }]);
    const landingOnly = { ...repo, config: { ...repo.config, commands: { ...repo.config.commands, lines: [{ name: "build", places: 1, kinds: ["landing" as const] }] } } };

    const script = runnerScript(repo, tree, "data");

    expect(script).toContain("  'green'|'land') line_name='build'; line_places=1;");
    expect(script).not.toContain("'landing'");
    expect(runnerScript(landingOnly, tree, "data").includes("line_")).toBe(false);
  });

  test("a run that joins a line and finds its place free records waited 0", async () => {
    const { tree } = await lined([BUILD]);

    await startRun(tree, ["green", "--task", "B2:4 manifest", "--", "true"]).done;

    expect((await results(tree))[0]?.["waited"]).toBe("0\n");
  });
});

