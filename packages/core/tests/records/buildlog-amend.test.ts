import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { closeCycle } from "../../src/cycles/close.ts";
import { appendBuildlog, importBuildlog, readBuildlog, renderBuildlog } from "../../src/records/buildlog.ts";
import { AT, cycling } from "../support/cycling.ts";
import { CLOSE_INPUT } from "../support/pending.ts";
import { makeTracked } from "../support/tracked.ts";

const section = { group: "web", milestone: "M2", title: "The pages", date: "2026-12-01" };
const first = { ...section, commits: ["aaa1111", "bbb2222"], built: "the first two pages", verified: [{ what: "the unit suite", check: "npm test" }] };

describe("amending a build log section", () => {
  test("adds commits without repeats, markdown and built as new paragraphs, and rows after the section's, and renders them", async () => {
    const { repo } = await makeTracked();
    await appendBuildlog(repo, { ...first, markdown: "The pages came first." });

    const { entry } = await appendBuildlog(repo, { group: "web", milestone: "M2", amend: true, commits: ["bbb2222", "ccc3333"], markdown: "Then the last one.", built: "the last page", verified: [{ what: "the pages", check: "npm run e2e", totals: { passed: 3 } }], open: ["the print view"] });

    expect(entry).toEqual({ ...section, markdown: "The pages came first.\n\nThen the last one.", commits: ["aaa1111", "bbb2222", "ccc3333"], built: "the first two pages\n\nthe last page", verified: [...first.verified, { what: "the pages", check: "npm run e2e", totals: { passed: 3 } }], open: ["the print view"] });
    expect((await readBuildlog(repo)).entries).toEqual([entry]);
    expect(renderBuildlog(await readBuildlog(repo), "web")).toBe([
      "# web: build log",
      "",
      "## M2. The pages, 2026-12-01",
      "",
      "The pages came first.",
      "",
      "Then the last one.",
      "",
      "**Built:** the first two pages",
      "",
      "the last page",
      "",
      "**Verified:**",
      "- the unit suite: `npm test`",
      "- the pages: `npm run e2e` (passed 3)",
      "",
      "**Open:**",
      "- the print view",
      "",
    ].join("\n"));
  });

  test("replaces the title and the date only when they are given", async () => {
    const { repo } = await makeTracked();
    await appendBuildlog(repo, first);

    const kept = await appendBuildlog(repo, { group: "web", milestone: "M2", amend: true, decided: ["one page per route"] });
    const renamed = await appendBuildlog(repo, { group: "web", milestone: "M2", amend: true, title: "Every page", date: "2026-12-09" });

    expect(kept.entry).toMatchObject({ title: "The pages", date: "2026-12-01", decided: ["one page per route"] });
    expect(renamed.entry).toMatchObject({ title: "Every page", date: "2026-12-09", decided: ["one page per route"] });
  });

  test("an amended section still renders as a log that imports back as it is", async () => {
    const { repo, root } = await makeTracked();
    await appendBuildlog(repo, first);
    await appendBuildlog(repo, { group: "web", milestone: "M2", amend: true, built: "the last page", corrected: ["the routes"] });
    const rendered = renderBuildlog(await readBuildlog(repo), "web");
    await writeFile(join(root, "web-log.md"), rendered);

    const imported = await importBuildlog(repo, join(root, "web-log.md"), "web");

    expect(imported.entries).toBe(1);
    expect(renderBuildlog(await readBuildlog(repo), "web")).toBe(rendered);
  });
});

describe("a build log append that is refused", () => {
  test("an amend with no section to amend says to leave amend out", async () => {
    const { repo } = await makeTracked();

    await expect(appendBuildlog(repo, { group: "web", milestone: "M2", amend: true, built: "x" })).rejects.toThrow("web's build log has no section for M2 to amend; leave amend out to add one");
    expect((await readBuildlog(repo)).entries).toEqual([]);
  });

  test("a second section without amend says to give amend: true", async () => {
    const { repo } = await makeTracked();
    await appendBuildlog(repo, first);

    await expect(appendBuildlog(repo, { ...section, built: "more" })).rejects.toThrow("web's build log already has a section for M2; give amend: true to add to it");
  });

  test("a new section without a title or a date, and an amend that adds nothing", async () => {
    const { repo } = await makeTracked();

    await expect(appendBuildlog(repo, { group: "web", milestone: "M2", built: "x" })).rejects.toThrow("a new section needs a title and a date; with amend: true they may be left out");
    await appendBuildlog(repo, first);
    await expect(appendBuildlog(repo, { group: "web", milestone: "M2", amend: true, commits: ["aaa1111"] })).rejects.toThrow("the amend adds nothing to web's section for M2: give markdown, new commits, a field, a title or a date");
    await expect(appendBuildlog(repo, { group: "web", milestone: "M2", amend: true, date: "9 December" })).rejects.toThrow("the date must be YYYY-MM-DD, not '9 December'");
  });

  test("a milestone of a closed cycle is refused as before", async () => {
    const { repo, operator } = await cycling();
    await closeCycle(repo, operator, CLOSE_INPUT, AT);

    await expect(appendBuildlog(repo, { group: "core", milestone: "A1", amend: true, built: "more" })).rejects.toThrow("A1 was archived with cycle 1, so nothing more is recorded against it");
  });
});
