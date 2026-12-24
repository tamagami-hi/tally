import { describe, expect, test } from "vitest";
import { checkLedger } from "../../src/ledger/audit.ts";
import { MOST_NAMED_SHOWN, namedLine } from "../../src/ledger/named.ts";
import { Records } from "../../src/store/records.ts";
import { sh } from "../support/repo.ts";
import { makeTracked, type Tracked } from "../support/tracked.ts";

async function named(tracked: Tracked, subject: string, trailer?: string): Promise<string> {
  await sh(tracked.root, ["commit", "-q", "--allow-empty", "-m", subject, ...(trailer === undefined ? [] : ["-m", trailer])]);
  return sh(tracked.root, ["rev-parse", "--short=7", "HEAD"]);
}

const checked = async (tracked: Tracked) => checkLedger(tracked.repo, await new Records(tracked.repo).readLedger());

describe("ledger_check's named", () => {
  test("lists each commit whose Task trailer names what the ledger lacks, newest first, with its names and why, and says so in a line", async () => {
    const tracked = await makeTracked();
    const unknown = await named(tracked, "feat: elsewhere", "Task: M9:1 a thing");
    await named(tracked, "feat: planned", "Task: B2:4 manifest");
    await named(tracked, "feat: bare");
    const both = await named(tracked, "feat: both", "Task: B2:4 manifest\nTask: B2:4");

    const { check, text } = await checked(tracked);

    expect(check.named).toEqual({ total: 2, shown: [
      { commit: both, subject: "feat: both", names: ["B2:4 manifest", "B2:4"], why: "'4' is not planned in B2" },
      { commit: unknown, subject: "feat: elsewhere", names: ["M9:1 a thing"], why: "no milestone 'M9'" },
    ] });
    expect(check.missing).toHaveLength(4);
    expect(text.split("\n")).toContain(`2 commits on main name in a Task trailer what the ledger does not have: ${both} 'feat: both': '4' is not planned in B2; ${unknown} 'feat: elsewhere': no milestone 'M9'`);
  });

  test("is there and empty when no commit names what the ledger lacks", async () => {
    const tracked = await makeTracked();
    await named(tracked, "feat: bare");

    const { check, text } = await checked(tracked);

    expect(check.named).toStrictEqual({ total: 0, shown: [] });
    expect(text).not.toMatch(/Task trailer/);
  });

  test("shows the newest ten, and the line counts the rest", async () => {
    const tracked = await makeTracked();
    for (let n = 1; n <= MOST_NAMED_SHOWN + 2; n += 1) await named(tracked, `feat: ${n}`, `Task: M9:${n}`);

    const { check, text } = await checked(tracked);

    expect(check.named.total).toBe(MOST_NAMED_SHOWN + 2);
    expect(check.named.shown.map((one) => one.subject)[0]).toBe(`feat: ${MOST_NAMED_SHOWN + 2}`);
    expect(check.named.shown).toHaveLength(MOST_NAMED_SHOWN);
    expect(text).toMatch(/; and 2 more$/m);
    expect(MOST_NAMED_SHOWN).toBe(10);
  });

  test("one commit is said in the singular", () => {
    expect(namedLine({ total: 1, shown: [{ commit: "abc1234", subject: "feat: x", names: ["M9:1"], why: "no milestone 'M9'" }] })).toBe("1 commit on main names in a Task trailer what the ledger does not have: abc1234 'feat: x': no milestone 'M9'");
    expect(namedLine({ total: 0, shown: [] })).toBeUndefined();
  });
});
