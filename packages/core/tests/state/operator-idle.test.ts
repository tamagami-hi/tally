import { describe, expect, test } from "vitest";
import { configSchema } from "../../src/schema/config.ts";
import { expireSessions } from "../../src/state/expire.ts";
import { getSession, listSessions, openSession } from "../../src/state/sessions.ts";
import type { Repo } from "../../src/store/records.ts";
import { makeTracked, trackedConfig } from "../support/tracked.ts";

const MINUTE = 60_000;
const T0 = new Date("2026-12-24T08:00:00.000Z");
const after = (minutes: number): Date => new Date(T0.getTime() + minutes * MINUTE);
const shown = (at: Date): string => `${at.toISOString().slice(0, 16).replace("T", " ")} UTC`;

const limited = (repo: Repo, sessions: { idleMinutes: number; operatorIdleMinutes?: number }): Repo => ({ ...repo, config: { ...repo.config, sessions } });

describe("an operator session's own idle limit", () => {
  test("sessions.operatorIdleMinutes keeps an operator session open past the track sessions' limit, and ends it after its own", async () => {
    const { repo: made, root, trees } = await makeTracked();
    const repo = limited(made, { idleMinutes: 30, operatorIdleMinutes: 120 });
    const operator = await openSession(repo, { worktree: root, agent: "op" }, T0);
    const track = await openSession(repo, { worktree: trees["data"]!, agent: "claude" }, T0);

    const first = await expireSessions(repo, after(31));
    const second = await expireSessions(repo, after(121));

    expect(first.map((one) => one.id)).toEqual([track.id]);
    expect(second.map((one) => one.id)).toEqual([operator.id]);
    expect(await listSessions(repo)).toEqual([]);
  });

  test("without it an operator session ends after sessions.idleMinutes, as before", async () => {
    const { repo: made, root } = await makeTracked();
    const repo = limited(made, { idleMinutes: 30 });
    const operator = await openSession(repo, { worktree: root, agent: "op" }, T0);

    expect((await expireSessions(repo, after(31))).map((one) => one.id)).toEqual([operator.id]);
  });

  test("the sentence an expired session is answered with names the limit that applied", async () => {
    const { repo: made, root, trees } = await makeTracked();
    const repo = limited(made, { idleMinutes: 30, operatorIdleMinutes: 120 });
    const operator = await openSession(repo, { worktree: root, agent: "op" }, T0);
    const track = await openSession(repo, { worktree: trees["data"]!, agent: "claude" }, T0);

    await expireSessions(repo, after(31));
    await expireSessions(repo, after(121));

    await expect(getSession(repo, track.id)).rejects.toThrow(`session ${track.id} (claude on data) expired at ${shown(after(31))} after 31 idle minutes, past its limit of 30 (sessions.idleMinutes); open a new one with session_open`);
    await expect(getSession(repo, operator.id)).rejects.toThrow(`session ${operator.id} (op on main) expired at ${shown(after(121))} after 121 idle minutes, past its limit of 120 (sessions.operatorIdleMinutes); open a new one with session_open`);
  });

  test("the config takes the key, positive, beside idleMinutes", () => {
    const base = { ...trackedConfig, sessions: { idleMinutes: 30, operatorIdleMinutes: 600 } };

    expect(configSchema.parse(base).sessions).toEqual({ idleMinutes: 30, operatorIdleMinutes: 600 });
    expect(configSchema.safeParse({ ...trackedConfig, sessions: { idleMinutes: 30, operatorIdleMinutes: 0 } }).success).toBe(false);
  });
});
