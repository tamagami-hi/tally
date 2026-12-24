import { describe, expect, test } from "vitest";
import { makeTracked } from "../../core/tests/support/tracked.ts";
import { serving, sessionOn, taskOf } from "./support/calling.ts";

async function tracked() {
  const made = await makeTracked();
  const call = await serving(made.repo);
  return { ...made, call, data: await sessionOn(call, made.trees["data"]!), engine: await sessionOn(call, made.trees["engine"]!, "e"), operator: await sessionOn(call, made.root, "op") };
}

describe("task_plan with move", () => {
  test("an operator session moves a task to the call's track with its details", async () => {
    const { call, data, operator } = await tracked();
    await call("task_plan", { sessionId: data, milestone: "B2", tasks: [{ id: "5 transcoder", brief: "transcode the feed", paths: ["src/transcode"] }] });

    const moved = await call("task_plan", { sessionId: operator, milestone: "B2", track: "engine", tasks: ["5 transcoder"], move: true });

    expect(moved.isError, moved.text).toBe(false);
    expect(moved.structured["message"]).toBe("B2: planned 0 new task(s); moved 5 transcoder to track engine");
    expect(await taskOf(call, "B2", "5 transcoder")).toMatchObject({ track: "engine", brief: "transcode the feed", paths: ["src/transcode"] });
  });

  test("a track's session is refused", async () => {
    const { call, engine } = await tracked();

    const refused = await call("task_plan", { sessionId: engine, milestone: "B2", tasks: ["5 transcoder"], move: true });

    expect(refused.text).toBe("only an operator session moves a task to another track");
    expect(await taskOf(call, "B2", "5 transcoder")).toMatchObject({ track: "data" });
  });

  test("a claimed task is refused, naming who holds it", async () => {
    const { call, data, operator } = await tracked();
    await call("task_claim", { sessionId: data, milestone: "B2", task: "5 transcoder" });

    const refused = await call("task_plan", { sessionId: operator, milestone: "B2", track: "engine", tasks: ["5 transcoder"], move: true });

    expect(refused.text).toBe("'5 transcoder' in B2 is claimed by a on track data, so it is not moved; move it once the claim is released");
    expect(await taskOf(call, "B2", "5 transcoder")).toMatchObject({ track: "data" });
  });
});
