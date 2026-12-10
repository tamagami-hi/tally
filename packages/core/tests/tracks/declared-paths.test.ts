import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { applying } from "../../src/context/order.ts";
import type { Entry } from "../../src/context/entries.ts";
import { checkLedger } from "../../src/ledger/audit.ts";
import { Records, type Repo } from "../../src/store/records.ts";
import { closeTrack } from "../../src/tracks/close.ts";
import { closeIdleTracks } from "../../src/tracks/idle.ts";
import { listNotes } from "../../src/records/notes.ts";
import { openTrack } from "../../src/tracks/open.ts";
import { helped } from "../support/helped.ts";
import { opening } from "../support/opening.ts";
import { makeTracked } from "../support/tracked.ts";

const withPaths = (repo: Repo, paths: string[] | undefined): Repo => ({ ...repo, config: { ...repo.config, tracks: repo.config.tracks.map((track) => (track.name === "data" ? { ...track, ...(paths === undefined ? {} : { paths }) } : track)) } });
const entry = (paths: string[]): Entry => ({ id: "area-1", kind: "area", title: "the sources", text: "x", paths, tags: [], refs: [], by: { track: "main", agent: "operator" }, at: "2026-12-01T00:00:00.000Z" }) as unknown as Entry;
const UNREADABLE = async (): Promise<undefined> => undefined;
const UNCHECKED = "could not be read, so the notes were kept without the check";

describe("an empty list of paths (6a)", () => {
  test("means no paths for ledger_check, the work order's area and track_open", async () => {
    const tracked = await makeTracked();
    const ledger = await new Records(tracked.repo).readLedger();
    const { repo, root, operator } = await opening();

    expect(await checkLedger(withPaths(tracked.repo, []), ledger, "data")).toEqual(await checkLedger(withPaths(tracked.repo, undefined), ledger, "data"));
    expect(applying(withPaths(tracked.repo, []), "data", [entry(["src"])])).toHaveLength(1);
    await openTrack(repo, operator, { name: "loose", purpose: "anything", paths: [] });
    expect((JSON.parse(await readFile(join(root, "docs/records/tracks.json"), "utf8")) as { tracks: Record<string, unknown>[] }).tracks[0]).not.toHaveProperty("paths");
  });
});

describe("a declared path, checked in its normal form (6b)", () => {
  test("is refused as absolute or leaving the worktree after trimming, and repeated slashes collapse", async () => {
    const { repo, operator } = await opening();

    await expect(openTrack(repo, operator, { name: "abs", purpose: "x", paths: [" /etc"] })).rejects.toThrow("a track's paths are relative to its worktree:  /etc");
    await expect(openTrack(repo, operator, { name: "up", purpose: "x", paths: [" web/../x"] })).rejects.toThrow("a track's paths are relative to its worktree:  web/../x");
    expect((await openTrack(repo, operator, { name: "double", purpose: "x", paths: ["web//x"] })).track.paths).toEqual(["web/x"]);
  });
});

describe("a free space that cannot be read (6g)", () => {
  test("is said by the close's answer, and by the idle close's note and its problem line once", async () => {
    const { repo, root, operator, fresh } = await opening();
    await openTrack(repo, operator, { name: "helper", purpose: "x" });
    await writeFile(join(root, ".temp/worktrees/helper/.temp/helper/notes.md"), "kept\n");

    const closed = await closeTrack(await fresh(), operator, "helper", new Date(), { freeSpace: UNREADABLE });

    expect(closed.kept).toBeDefined();
    expect(closed.unchecked).toBe(`the free space at ${join(root, ".temp/closed")} ${UNCHECKED}`);

    const made = await helped({}, new Date("2026-11-12T09:00:00.000Z"));
    await new Records(made.repo).update((ledger) => ({ ledger: { ...ledger, milestones: ledger.milestones.map((m) => ({ ...m, tasks: [...m.tasks, { id: "helper work", track: "helper", status: "landed" as const, commit: "abc1234", also: [] }] })) }, message: "planned" }));
    await writeFile(join(made.tree, ".temp", "helper", "notes.md"), "kept\n");
    const idle = await closeIdleTracks(await made.fresh(), new Date("2026-11-12T10:01:00.000Z"), { freeSpace: UNREADABLE });
    const told = (await listNotes(await made.fresh(), { track: "data", state: "all" })).map((note) => note.text);

    expect(idle.closed).toEqual(["helper"]);
    expect(idle.problems).toEqual([`helper: the free space at ${join(made.root, ".temp/closed")} ${UNCHECKED}`]);
    expect(told[0]).toContain(`The free space at ${join(made.root, ".temp/closed")} ${UNCHECKED}.`);
  });
});
