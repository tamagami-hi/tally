import { describe, expect, test } from "vitest";
import { sh } from "../../core/tests/support/repo.ts";
import { makeTracked } from "../../core/tests/support/tracked.ts";
import { commitOn } from "../../core/tests/support/landing.ts";
import { connect, opened } from "./support/connect.ts";

describe("land_run with a target its session may not write", () => {
  test("is refused before anything lands, and main does not move", async () => {
    const { repo, root, trees } = await makeTracked();
    const { call } = await connect(repo);
    const data = await opened(call, trees["data"]!);
    await commitOn(trees["data"]!, "src/d.rs", "feat: d");
    const main = await sh(root, ["rev-parse", "main"]);

    const refused = await call("land_run", { sessionId: data, milestone: "B2", task: "T9 store" });

    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("is bound to track data and may not write track engine's records");
    expect(await sh(root, ["rev-parse", "main"])).toBe(main);
  });
});
