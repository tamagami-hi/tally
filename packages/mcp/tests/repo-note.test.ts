import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { describe, expect, test } from "vitest";
import { createTallyServer } from "../src/server.ts";
import { manyRepos } from "../src/source.ts";
import { addRepo } from "../../core/src/repos/list.ts";
import { Repos } from "../../core/src/repos/repos.ts";
import { openRepo } from "../../core/src/store/records.ts";
import { tmpDir } from "../../core/tests/support/tmp.ts";
import { makeTracked } from "../../core/tests/support/tracked.ts";
import { serving } from "./support/calling.ts";

const NOTE = "its config still holds a `locks` key, which nothing reads since 0.15.0; a build line (`commands.lines`) is what took its place";

async function withoutLocks(): Promise<string> {
  const made = await makeTracked();
  const path = join(made.root, "docs", "records", "config.json");
  const { locks: _locks, ...config } = JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>;
  await writeFile(path, `${JSON.stringify(config, null, 2)}\n`);
  return made.root;
}

async function listedBy(source: ReturnType<typeof manyRepos>) {
  const server = createTallyServer(source);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(clientSide);
  return (await client.callTool({ name: "repo_list", arguments: {} })).structuredContent as { repos: Record<string, unknown>[] };
}

describe("repo_list and a config that still names locks", () => {
  test("carries a note on that repository's row, and none on a row whose config has no locks key", async () => {
    const home = await tmpDir("tally-home-");
    const named = await makeTracked();
    await addRepo(home, { root: named.root, name: "alpha" });
    await addRepo(home, { root: await withoutLocks(), name: "beta" });

    const { repos } = await listedBy(manyRepos(new Repos(home)));

    expect(repos.map((row) => row["note"])).toEqual([NOTE, undefined]);
  });

  test("says the same on a server of one repository", async () => {
    const named = await serving((await makeTracked()).repo);
    const bare = await serving(await openRepo(await withoutLocks()));

    const rows = [(await named("repo_list")).structured["repos"], (await bare("repo_list")).structured["repos"]] as Record<string, unknown>[][];

    expect(rows.map((one) => one[0]?.["note"])).toEqual([NOTE, undefined]);
  });
});
