import { describe, expect, test } from "vitest";
import { sh } from "../../core/tests/support/repo.ts";
import { makeTracked } from "../../core/tests/support/tracked.ts";
import { connect } from "./support/connect.ts";

interface Row {
  id: string;
  builtCount?: number;
  tasks: { id: string; built?: unknown }[];
}

describe("board_get and a task built and waiting", () => {
  test("answers built on that task's row only, and the milestone's count of them, in the whole board and the open one", async () => {
    const { repo, trees } = await makeTracked();
    await sh(trees["data"] ?? "", ["commit", "-q", "--allow-empty", "-m", "feat: manifest", "-m", "Task: B2:4 manifest"]);
    const commit = await sh(trees["data"] ?? "", ["rev-parse", "--short=7", "HEAD"]);
    const { call } = await connect(repo);

    for (const rows of ["all", "open"]) {
      const board = await call("board_get", { rows });
      const row = (board.structured["rows"] as Row[]).find((one) => one.id === "B2");
      expect(row?.tasks.find((task) => task.id === "4 manifest")?.built).toEqual({ commit, track: "data", at: expect.any(String) });
      expect(row?.tasks.filter((task) => task.built !== undefined)).toHaveLength(1);
      expect(row?.builtCount).toBe(1);
    }
  });
});
