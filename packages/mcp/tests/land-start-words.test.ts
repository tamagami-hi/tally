import { describe, expect, test } from "vitest";
import { makeTracked } from "../../core/tests/support/tracked.ts";
import { connect } from "./support/connect.ts";

describe("land_start's words", () => {
  test("say what a landing with neither milestone nor task records: what its commits' Task trailers name", async () => {
    const { repo } = await makeTracked();
    const { client } = await connect(repo);

    const listed = (await client.listTools()).tools.find((tool) => tool.name === "land_start");

    expect(listed?.description).toContain("milestone and task record that task, `deferred` as task_land; with neither, the commits' Task trailers do.");
  });
});
