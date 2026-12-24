import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { steadyRounds } from "../../src/land/line-shell.ts";
import { FAST, beatAt, holderOf, joined, lineBench, nowSeconds, placeNames, seenSteady, step, ticketNames } from "../support/line-sh.ts";

const TOOK = 'line_try && printf %s "$line_place"';

describe("the build line's steps, one at a time under sh", () => {
  test("a run joins at the back, and the head of the line takes the first free place", async () => {
    const bench = await lineBench(1);
    const first = await joined(bench);
    const second = await joined(bench);

    const positions = [await step(bench, { ticket: first }, "line_position; printf %s $line_pos"), await step(bench, { ticket: second }, "line_position; printf %s $line_pos")];
    const took = await step(bench, { ticket: first }, TOOK);

    expect(second > first).toBe(true);
    expect(positions.map((ran) => ran.out)).toEqual(["1", "2"]);
    expect([took.out, await holderOf(bench, 1)]).toEqual(["1", first]);
    expect((await step(bench, { ticket: second }, "line_position; printf %s $line_pos")).out).toBe("1");
  });

  test("a holder whose recorded process is no process here, but whose beat is fresh, keeps its place", async () => {
    const bench = await lineBench(1);
    const holder = await joined(bench);
    await step(bench, { ticket: holder }, TOOK);
    await step(bench, { ticket: holder }, 'printf "%s\\n" 999999 > "$line_dir/tickets/$line_ticket/pid"');
    const waiter = await joined(bench, { track: "web" });

    const tried = await step(bench, { ticket: waiter }, TOOK);

    expect(tried.code).toBe(1);
    expect([await holderOf(bench, 1), await ticketNames(bench)]).toEqual([holder, [holder, waiter]]);
  });

  test("a holder whose beat stopped gives its place to the head of the line, and its ticket goes", async () => {
    const bench = await lineBench(1);
    const holder = await joined(bench);
    await step(bench, { ticket: holder }, TOOK);
    await beatAt(bench, holder, nowSeconds() - 100);
    const waiter = await joined(bench, { track: "web" });
    await seenSteady(bench, waiter, holder);

    const tried = await step(bench, { ticket: waiter, round: 1 }, TOOK);

    expect([tried.out, await holderOf(bench, 1), await ticketNames(bench), await placeNames(bench)]).toEqual(["1", waiter, [waiter], ["1"]]);
  });

  test("two waiters saw one quiet place: the second frees and takes it, and the first, seizing the fresh place, puts it back", async () => {
    const bench = await lineBench(1);
    const dead = await joined(bench);
    await step(bench, { ticket: dead }, TOOK);
    await beatAt(bench, dead, nowSeconds() - 100);
    const late = await joined(bench, { track: "web" });
    const quick = await joined(bench, { track: "docs" });
    await seenSteady(bench, late, dead);
    await seenSteady(bench, quick, dead);

    const sawQuiet = await step(bench, { ticket: late, round: 1 }, 'line_quiet "$line_dir/places/1"');
    const tookIt = await step(bench, { ticket: quick, round: 1 }, "line_free 1 && line_claim 1 && line_took 1");
    const seized = await step(bench, { ticket: late, round: 1 }, "line_seize 1");
    const inspected = await step(bench, { ticket: late, round: 1 }, "line_inspect 1");

    expect([sawQuiet.code, tookIt.code, seized.code, inspected.code]).toEqual([0, 0, 0, 1]);
    expect([await holderOf(bench, 1), await placeNames(bench)]).toEqual([quick, ["1"]]);
    expect(await ticketNames(bench)).toEqual([late, quick]);
  });

  test("a place taken while another's was seized: the live holder is put at a free place, and with none free the line has one run too many", async () => {
    for (const places of [2, 1]) {
      const bench = await lineBench(places);
      const holder = await joined(bench);
      await step(bench, { ticket: holder }, TOOK);
      const seizer = await joined(bench, { track: "web" });
      const taker = await joined(bench, { track: "docs" });

      await step(bench, { ticket: seizer }, "line_seize 1");
      await step(bench, { ticket: taker }, "line_claim 1");
      const inspected = await step(bench, { ticket: seizer }, "line_inspect 1");

      expect(inspected.code).toBe(1);
      expect([await holderOf(bench, 1), await holderOf(bench, 2)]).toEqual(places === 2 ? [taker, holder] : [taker, undefined]);
      expect(await placeNames(bench)).toEqual(places === 2 ? ["1", "2"] : ["1"]);
    }
  });

  test("giving back takes this run's place and its ticket, and leaves a place another run holds", async () => {
    const bench = await lineBench(2);
    const mine = await joined(bench);
    await step(bench, { ticket: mine }, TOOK);
    const other = await joined(bench, { track: "web" });
    await step(bench, { ticket: other }, TOOK);

    await step(bench, { ticket: mine }, "line_release");

    expect([await holderOf(bench, 1), await holderOf(bench, 2), await ticketNames(bench)]).toEqual([undefined, other, [other]]);
  });

  test("a waiter at the head that was killed holds nobody up: its quiet ticket is swept, and the next is the head", async () => {
    const bench = await lineBench(1);
    const killed = await joined(bench);
    await beatAt(bench, killed, nowSeconds() - 100);
    const next = await joined(bench, { track: "web" });
    await seenSteady(bench, next, killed);

    const position = await step(bench, { ticket: next, round: 1 }, "line_sweep; line_position; printf %s $line_pos");

    expect([position.out, await ticketNames(bench)]).toEqual(["1", [next]]);
  });

  test("a seized place left by a seizer that died is swept, so nothing is left outside the places", async () => {
    const bench = await lineBench(1);
    const holder = await joined(bench);
    await step(bench, { ticket: holder }, TOOK);
    const seizer = await joined(bench, { track: "web" });
    await step(bench, { ticket: seizer }, "line_seize 1");
    await step(bench, { ticket: seizer }, 'rm -rf "$line_dir/tickets/$line_ticket"');
    const next = await joined(bench, { track: "docs" });

    await step(bench, { ticket: next }, "line_sweep");

    expect(await placeNames(bench)).toEqual([]);
  });

  test("the waiting line names the position and each holder, and is said again only when one of them changes", async () => {
    const bench = await lineBench(1);
    const holder = await joined(bench, { track: "api", kind: "green" }, ["cargo", "test", "--workspace"]);
    await step(bench, { ticket: holder }, TOOK);
    const waiter = await joined(bench, { track: "web" });

    const said = await step(bench, { ticket: waiter }, "line_position; line_say; line_say; line_position; line_say");

    expect(said.err).toBe("tally: waiting for the build line, position 1; place 1 is api's green (cargo test --workspace), 0 min\n");
  });

  test("a long command is cut at 80 bytes, never inside a character", async () => {
    const bench = await lineBench(1);
    const whole = await joined(bench, {}, [`${"a".repeat(78)}é`, "z"]);
    const broken = await joined(bench, {}, [`${"a".repeat(79)}é`, "z"]);

    const shown = [await step(bench, {}, `line_about ${whole}`), await step(bench, {}, `line_about ${broken}`)];

    expect(shown.map((ran) => ran.out.split("(")[1]?.split(")")[0])).toEqual([`${"a".repeat(78)}é`, "a".repeat(79)]);
  });

  test("a ticket keeps the run's track, kind, command and process for a person to read", async () => {
    const bench = await lineBench(1);
    const ticket = await joined(bench, { track: "api", kind: "build" }, ["sh", "-c", "echo 'a b' \"c\""]);
    const folder = join(bench.dir, "tickets", ticket);

    const kept = await Promise.all(["track", "kind", "argv"].map((name) => readFile(join(folder, name), "utf8")));

    expect(kept).toEqual(["api\n", "build\n", "sh\0-c\0echo 'a b' \"c\"\0"]);
    expect(Number((await readFile(join(folder, "pid"), "utf8")).trim())).toBeGreaterThan(0);
  });

  test("two looks in one round count once: the sweep and the try in one round raise a dead holder's count by one, so it is freed at the steady round and not before", async () => {
    const bench = await lineBench(1);
    const dead = await joined(bench);
    await step(bench, { ticket: dead }, TOOK);
    await beatAt(bench, dead, nowSeconds() - 100);
    const waiter = await joined(bench, { track: "web" });

    const took: string[] = [];
    const counts: string[] = [];
    for (let round = 1; round <= steadyRounds(FAST); round += 1) {
      took.push((await step(bench, { ticket: waiter, round }, 'line_sweep; line_position; if [ "$line_pos" = 1 ] && line_try; then printf took; fi')).out);
      counts.push((await readFile(join(bench.dir, "tickets", waiter, "seen", dead), "utf8").catch(() => "")).trim().split(" ")[1] ?? "");
    }

    expect(took).toEqual([...Array.from({ length: steadyRounds(FAST) - 1 }, () => ""), "took"]);
    expect(counts.slice(0, -1)).toEqual(Array.from({ length: steadyRounds(FAST) - 1 }, (_, index) => String(index + 1)));
  });
});

