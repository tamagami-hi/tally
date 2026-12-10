import { describe, expect, test } from "vitest";
import { readBuildlog, renderBuildlog } from "../../core/src/records/buildlog.ts";
import { makeTracked } from "../../core/tests/support/tracked.ts";
import { connect, opened } from "./support/connect.ts";

const section = { group: "data", milestone: "B2", title: "The replay store", date: "2026-11-05" };

async function serving() {
  const { repo, trees } = await makeTracked();
  const { call } = await connect(repo);
  return { repo, call, sessionId: await opened(call, trees["data"]!) };
}

describe("the build log through the tools", () => {
  test("buildlog_append takes fields in place of Markdown, and the rendered log shows them as a section", async () => {
    const { repo, call, sessionId } = await serving();

    const appended = await call("buildlog_append", { sessionId, ...section, built: "the store", verified: [{ what: "the unit suite", check: "npm test", totals: { passed: 101, failed: 0 } }], open: ["the persisted store"] });
    const rendered = renderBuildlog(await readBuildlog(repo), "data");

    expect(appended.isError).toBe(false);
    expect(appended.structured["entry"]).toEqual({ ...section, markdown: "", commits: [], built: "the store", verified: [{ what: "the unit suite", check: "npm test", totals: { passed: 101, failed: 0 } }], open: ["the persisted store"] });
    expect(rendered).toBe("# data: build log\n\n## B2. The replay store, 2026-11-05\n\n**Built:** the store\n\n**Verified:**\n- the unit suite: `npm test` (passed 101, failed 0)\n\n**Open:**\n- the persisted store\n");
  });

  test("buildlog_append with Markdown alone answers as it did, and with neither it is refused", async () => {
    const { call, sessionId } = await serving();

    const appended = await call("buildlog_append", { sessionId, ...section, markdown: "**Built:** the store.\n", commits: ["abc1234"] });
    const refused = await call("buildlog_append", { sessionId, ...section, milestone: "B3" });

    expect(appended.structured["entry"]).toEqual({ ...section, markdown: "**Built:** the store.", commits: ["abc1234"] });
    expect(Object.keys(appended.structured["entry"] as object)).toEqual(["group", "milestone", "title", "date", "markdown", "commits"]);
    expect(refused).toMatchObject({ isError: true, text: "a build log entry needs a body: its markdown, or one of built, verified, decided, corrected and open" });
  });

  test("buildlog_append with amend adds to the section, with no title or date, and the section holds the added commit", async () => {
    const { repo, call, sessionId } = await serving();
    await call("buildlog_append", { sessionId, ...section, built: "the store", commits: ["abc1234"] });

    const amended = await call("buildlog_append", { sessionId, group: "data", milestone: "B2", amend: true, commits: ["abc1234", "def5678"], decided: ["keys are ids"] });
    const again = await call("buildlog_append", { sessionId, ...section, built: "more" });

    expect(amended.isError).toBe(false);
    expect(amended.structured["entry"]).toEqual({ ...section, markdown: "", commits: ["abc1234", "def5678"], built: "the store", decided: ["keys are ids"] });
    expect((await readBuildlog(repo)).entries).toHaveLength(1);
    expect(again).toMatchObject({ isError: true, text: "data's build log already has a section for B2; give amend: true to add to it" });
  });
});
