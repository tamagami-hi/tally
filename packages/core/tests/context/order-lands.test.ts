import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { sessionBrief } from "../../src/context/brief.ts";
import { COORDINATOR_LANDS, type OrderBrief } from "../../src/context/order.ts";
import { openSession } from "../../src/state/sessions.ts";
import type { Repo } from "../../src/store/records.ts";
import { cycling } from "../support/cycling.ts";

const landing = (repo: Repo, lands: boolean): Repo => ({ ...repo, config: { ...repo.config, roles: { builder: { lands } } } });

async function orderIn(lands?: boolean): Promise<OrderBrief> {
  const made = await cycling();
  const repo = lands === undefined ? made.repo : landing(made.repo, lands);
  const eng = await openSession(repo, { worktree: join(made.root, ".temp/worktrees/eng"), agent: "kiro" });
  return (await sessionBrief(repo, eng, "order")) as OrderBrief;
}

describe("who lands, in the work order", () => {
  test("says lands: true where the config says nothing, with no sentence", async () => {
    const order = await orderIn();

    expect(order.lands).toBe(true);
    expect(order.landing).toBeUndefined();
  });

  test("says lands: false and that the coordinator lands after review where builders do not land", async () => {
    const order = await orderIn(false);

    expect(order.lands).toBe(false);
    expect(order.landing).toBe(COORDINATOR_LANDS);
    expect(COORDINATOR_LANDS).toBe("The coordinator lands this track after review, so the builder's work ends at its hand-off.");
  });
});
