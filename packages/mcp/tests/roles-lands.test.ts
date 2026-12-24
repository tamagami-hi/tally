import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { openRepo } from "../../core/src/store/records.ts";
import { edit, landingFixture } from "../../core/tests/support/landing.ts";
import { sh } from "../../core/tests/support/repo.ts";
import { ROLE_PROTOCOL } from "../src/roles.ts";
import { connect, opened } from "./support/connect.ts";

async function landingRepo(lands?: boolean) {
  const fixture = await landingFixture("true");
  if (lands !== undefined) {
    const path = join(fixture.root, "docs/records/config.json");
    await writeFile(path, JSON.stringify({ ...JSON.parse(await readFile(path, "utf8")), roles: { builder: { lands } } }));
    await sh(fixture.root, ["commit", "-q", "-am", "records: who lands"]);
  }
  await edit(fixture.tree, "src/a.rs");
  return { ...fixture, repo: await openRepo(fixture.root) };
}

const LANDING = { files: ["src/a.rs"], message: "feat(data): a\n" };

describe("land_start at a builder's address", () => {
  test("is refused, with who lands, where the repository's builders do not land, and nothing is queued", async () => {
    const { repo, tree } = await landingRepo(false);
    const builder = await connect(repo, undefined, "builder");
    const whole = await connect(repo);

    const refused = await builder.call("land_start", { sessionId: await opened(builder.call, tree), ...LANDING });
    const landed = await whole.call("land_start", { sessionId: await opened(whole.call, tree), ...LANDING });

    expect(refused.isError).toBe(true);
    expect(refused.text).toBe("a builder does not land in this repository (roles.builder.lands is false): The coordinator lands this track after review, so the builder's work ends at its hand-off. Write it with handoff_write, then session_close.");
    expect(landed.isError).toBe(false);
    expect(landed.structured["state"]).toBe("turn");
  });

  test("works as before where the config does not say, or says builders land", async () => {
    for (const lands of [undefined, true]) {
      const { repo, tree } = await landingRepo(lands);
      const builder = await connect(repo, undefined, "builder");

      const started = await builder.call("land_start", { sessionId: await opened(builder.call, tree), ...LANDING });

      expect(started.isError).toBe(false);
      expect(started.structured["state"]).toBe("turn");
    }
  });
});

describe("the builder's protocol", () => {
  test("lands at step 5 unless the work order says lands: false, and then goes on to the hand-off", () => {
    const steps = ROLE_PROTOCOL.builder.split("\n");

    expect(steps.find((line) => line.startsWith("5. "))).toBe("5. Unless the work order says lands: false, land_start, then run its run once in the background and read its output when it exits (land_wait is the polling way); with lands: false, go to step 6. task_wait marks a task that waits on another.");
    expect(steps.find((line) => line.startsWith("6. "))).toBe("6. handoff_write what the next session needs, then session_close.");
    expect(ROLE_PROTOCOL.builder.length).toBeLessThanOrEqual(1_500);
  });

  test("names a commit's task with its trailer at step 2, where the task is claimed", () => {
    const steps = ROLE_PROTOCOL.builder.split("\n");

    expect(steps.find((line) => line.startsWith("2. "))).toBe("2. task_claim a task before you change a file for it. End each commit's message with the trailer line Task: MILESTONE:TASK, in a last paragraph of its own.");
    expect(ROLE_PROTOCOL.builder.length).toBeLessThanOrEqual(1_500);
  });
});
