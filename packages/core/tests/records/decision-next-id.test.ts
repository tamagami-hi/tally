import { describe, expect, test } from "vitest";
import { recordDecision } from "../../src/records/decision-record.ts";
import { addDecision } from "../../src/records/decisions.ts";
import type { Repo } from "../../src/store/records.ts";
import { opening } from "../support/opening.ts";

const NOW = new Date("2026-11-21T09:00:00.000Z");
const ask = { group: "feeds", text: "The feed keeps its own clock.", said: "yes, its own clock" };

async function decided(repo: Repo, group: string, ids: string[]): Promise<void> {
  for (const id of ids) await addDecision(repo, { id, group, text: `about ${id}`, since: "2026-11-01", status: "in force" }, { operator: true });
}

describe("a group whose decision ids are of another form", () => {
  test("is refused naming the next free id of each form it uses, counted across every group", async () => {
    const { repo, operator } = await opening();
    await decided(repo, "feeds", ["API-1", "API-9", "WEB-15", "notes"]);
    await decided(repo, "engine", ["WEB-3", "API-4"]);
    await decided(repo, "other", ["WEB-15b"]);

    await expect(recordDecision(repo, operator, ask, NOW)).rejects.toThrow("feeds's decision ids are not all DEC-<n> (API-1, API-9, WEB-15, notes), so give the id; the next free are API-10, WEB-16");
  });

  test("names one form alone, keeps a zero-padded width, and counts DEC-<n> as it does already", async () => {
    const { repo, operator } = await opening();
    await decided(repo, "web", ["W-007", "DEC-2"]);
    await decided(repo, "core", ["DEC-11"]);
    await decided(repo, "docs", ["D1"]);

    await expect(recordDecision(repo, operator, { ...ask, group: "web" }, NOW)).rejects.toThrow("web's decision ids are not all DEC-<n> (W-007), so give the id; the next free are W-008, DEC-12");
    await expect(recordDecision(repo, operator, { ...ask, group: "docs" }, NOW)).rejects.toThrow(/^docs's decision ids are not all DEC-<n> \(D1\), so give the id; the next free is D2$/);
  });

  test("a group whose ids have no number at all is told only to give the id", async () => {
    const { repo, operator } = await opening();
    await decided(repo, "names", ["alpha"]);

    await expect(recordDecision(repo, operator, { ...ask, group: "names" }, NOW)).rejects.toThrow(/^names's decision ids are not all DEC-<n> \(alpha\), so give the id$/);
  });
});
