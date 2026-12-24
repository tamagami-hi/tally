import { chmod, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { TallyError } from "../../src/errors.ts";
import { assertLinksFound, linkSource } from "../../src/land/checkout.ts";
import { tmpDir } from "../support/tmp.ts";

const locked: string[] = [];

afterEach(async () => {
  while (locked.length > 0) await chmod(locked.pop() ?? "", 0o755);
});

async function places(): Promise<{ tree: string; root: string }> {
  const base = await tmpDir("tally-link-");
  const tree = join(base, "tree");
  const root = join(base, "root");
  await mkdir(tree, { recursive: true });
  await mkdir(root, { recursive: true });
  return { tree, root };
}

describe("reading where a linked folder is", () => {
  test("a path under a file is a folder that is not there, as a missing one is", async () => {
    const { tree, root } = await places();
    await writeFile(join(tree, "deps"), "a file where a folder would be");
    await mkdir(join(root, "deps", "inner"), { recursive: true });

    expect(await linkSource(tree, root, "deps/inner")).toEqual({ source: join(root, "deps", "inner"), fromMain: true });
  });

  test("any other failure is a TallyError that names the path and the cause", async () => {
    const { tree, root } = await places();
    await mkdir(join(tree, "locked", "deps"), { recursive: true });
    await chmod(join(tree, "locked"), 0o000);
    locked.push(join(tree, "locked"));

    const refused = await assertLinksFound(tree, root, ["locked/deps"]).then(() => undefined, (error: unknown) => error);

    expect(refused).toBeInstanceOf(TallyError);
    expect((refused as Error).message).toMatch(new RegExp(`^the landing cannot read ${join(tree, "locked", "deps")}: EACCES`));
  });
});
