import { describe, expect, test } from "vitest";
import { sh } from "../../core/tests/support/repo.ts";
import { makeTracked } from "../../core/tests/support/tracked.ts";
import { serving, sessionOn } from "./support/calling.ts";

async function on() {
  const { repo, root, trees } = await makeTracked();
  const call = await serving(repo);
  const operator = await sessionOn(call, root, "op");
  return { root, trees, call, operator };
}

describe("track_open with on, and its landing", () => {
  test("opens the branch at the base's head, web on, and track_list shows it", async () => {
    const { root, trees, call, operator } = await on();
    await sh(trees["data"] ?? "", ["commit", "-q", "--allow-empty", "-m", "feat: the base"]);

    const opened = await call("track_open", { sessionId: operator, name: "web", purpose: "the web part", on: "data", paths: ["src/web"] });
    const listed = await call("track_list", {});

    expect(opened.isError, opened.text).toBe(false);
    expect(opened.structured).toMatchObject({ name: "web", on: "data" });
    expect(await sh(root, ["rev-parse", "track/web"])).toBe(await sh(root, ["rev-parse", "track/data"]));
    expect((listed.structured["tracks"] as { name: string; on?: string }[]).find((one) => one.name === "web")).toMatchObject({ on: "data" });
  });

  test("land_start is refused while the base has not landed, and says what lands once the base is closed", async () => {
    const { trees, call, operator } = await on();
    await sh(trees["data"] ?? "", ["commit", "-q", "--allow-empty", "-m", "feat: the base"]);
    const stacked = await call("track_open", { sessionId: operator, name: "web", purpose: "the web part", on: "data", paths: ["src/web"] });
    await call("track_open", { sessionId: operator, name: "base", purpose: "a base with nothing", paths: ["src/base"] });
    const opened = await call("track_open", { sessionId: operator, name: "upper", purpose: "on the empty base", on: "base", paths: ["src/upper"] });
    const web = await sessionOn(call, stacked.structured["worktree"] as string, "kiro");
    const upperTree = opened.structured["worktree"] as string;
    await sh(upperTree, ["commit", "-q", "--allow-empty", "-m", "feat: upper"]);

    const held = await call("land_start", { sessionId: web });
    const closed = await call("track_close", { sessionId: operator, name: "base" });
    const upper = await sessionOn(call, upperTree, "claude");
    const free = await call("land_start", { sessionId: upper });

    expect(held.isError).toBe(true);
    expect(held.text).toContain("web stands on data, which has not landed; land data first");
    expect(closed.isError, closed.text).toBe(false);
    expect(free.isError, free.text).toBe(false);
    expect(free.structured["notice"]).toBe("upper stood on base, which is no longer open, so it lands as any track: every commit of its branch that main does not already hold lands with it");
  });
});
