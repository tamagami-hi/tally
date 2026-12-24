import { describe, expect, test } from "vitest";
import { recordDecision } from "../../src/records/decision-record.ts";
import { addDecision, readDecisions } from "../../src/records/decisions.ts";
import type { Repo } from "../../src/store/records.ts";
import { opening } from "../support/opening.ts";
import { heldTwice } from "../support/twins.ts";

const NOW = new Date("2026-11-21T09:00:00.000Z");

async function decided(repo: Repo, group: string, ids: string[]): Promise<void> {
  for (const id of ids) await addDecision(repo, { id, group, text: `about ${id}`, since: "2026-11-01", status: "in force" }, { operator: true });
}

const pairs = async (repo: Repo): Promise<string[][]> => (await readDecisions(repo)).decisions.map((one) => [one.group, one.id]);

describe("a decision id belongs to the repository", () => {
  test("an id another group holds is refused, naming that group and the next free id of its form", async () => {
    const { repo, operator } = await opening();
    await decided(repo, "platform", ["API-11", "API-18"]);

    await expect(recordDecision(repo, operator, { group: "plans", id: "API-11", text: "new", said: "yes" }, NOW)).rejects.toThrow(/^API-11 is already a decision of platform; the next free id is API-19$/);
    expect(await pairs(repo)).toEqual([["platform", "API-11"], ["platform", "API-18"]]);
  });

  test("a case variant of an id another group holds is refused the same way", async () => {
    const { repo, operator } = await opening();
    await decided(repo, "platform", ["API-11"]);

    await expect(recordDecision(repo, operator, { group: "plans", id: "api-11", text: "new", said: "yes" }, NOW)).rejects.toThrow("API-11 is already a decision of platform; the next free id is API-12");
  });

  test("an id with no number is told only to give another id", async () => {
    const { repo, operator } = await opening();
    await decided(repo, "names", ["alpha"]);

    await expect(recordDecision(repo, operator, { group: "plans", id: "alpha", text: "new", said: "yes" }, NOW)).rejects.toThrow(/^alpha is already a decision of names; give another id$/);
  });

  test("an id held twice already stays readable, and each is replaced within its own group", async () => {
    const { repo, operator } = await opening();
    await decided(repo, "platform", ["API-11"]);
    await heldTwice(repo, "API-11", "plans", "about API-11");

    await recordDecision(repo, operator, { group: "plans", id: "API-11", text: "plans' new", said: "yes", replaces: { why: "changed" } }, NOW);
    await recordDecision(repo, operator, { group: "platform", id: "API-11", text: "platform's new", said: "yes", replaces: { why: "changed" } }, NOW);

    const file = await readDecisions(repo);
    expect(file.decisions.map((one) => [one.group, one.id, one.text])).toEqual([["platform", "API-11", "platform's new"], ["plans", "API-11", "plans' new"]]);
    expect(file.replaced.map((one) => one.group)).toEqual(["plans", "platform"]);
  });

  test("an id no group holds is taken as before", async () => {
    const { repo, operator } = await opening();
    await decided(repo, "platform", ["API-11"]);

    await recordDecision(repo, operator, { group: "plans", id: "API-12", text: "new", said: "yes" }, NOW);

    expect(await pairs(repo)).toEqual([["platform", "API-11"], ["plans", "API-12"]]);
  });
});
