import { describe, expect, test } from "vitest";
import { sh } from "../../core/tests/support/repo.ts";
import { makeTracked } from "../../core/tests/support/tracked.ts";
import { connect } from "./support/connect.ts";

describe("ledger_check and a commit whose Task trailer names what the ledger lacks", () => {
  test("answers it in named, with its names and why, and says so in its text", async () => {
    const tracked = await makeTracked();
    await sh(tracked.root, ["commit", "-q", "--allow-empty", "-m", "feat: elsewhere", "-m", "Task: M9:1"]);
    const commit = await sh(tracked.root, ["rev-parse", "--short=7", "HEAD"]);
    const { call } = await connect(tracked.repo);

    const check = await call("ledger_check");

    expect(check.structured["named"]).toStrictEqual({ total: 1, shown: [{ commit, subject: "feat: elsewhere", names: ["M9:1"], why: "no milestone 'M9'" }] });
    expect(check.text).toBe(`${commit} feat: elsewhere\n1 commit on main names in a Task trailer what the ledger does not have: ${commit} 'feat: elsewhere': no milestone 'M9'`);
  });
});
