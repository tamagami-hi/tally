import { describe, expect, test } from "vitest";
import { makeTracked } from "../../core/tests/support/tracked.ts";
import { connect } from "./support/connect.ts";

describe("track_close's description", () => {
  test("names what its answer says was not kept: skipped and leftOut", async () => {
    const { repo } = await makeTracked();
    const { client } = await connect(repo);

    const description = (await client.listTools()).tools.find((tool) => tool.name === "track_close")?.description ?? "";

    expect(description).toContain("`skipped`");
    expect(description).toContain("`leftOut`");
  });
});
