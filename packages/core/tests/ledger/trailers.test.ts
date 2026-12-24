import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { judgeNames, messageNames, trailersOfCommits, trailersOfRange } from "../../src/ledger/trailers.ts";
import { Records } from "../../src/store/records.ts";
import { sh } from "../support/repo.ts";
import { makeTracked } from "../support/tracked.ts";

const AT = expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);

async function empty(root: string, ...paragraphs: string[]): Promise<string> {
  await sh(root, ["commit", "-q", "--allow-empty", ...paragraphs.flatMap((text) => ["-m", text])]);
  return sh(root, ["rev-parse", "--short=7", "HEAD"]);
}

describe("the Task trailer, read by git", () => {
  test("each commit's trailers come back in the order asked, the key read without regard to letter case", async () => {
    const { root } = await makeTracked();
    const one = await empty(root, "feat: one", "why it is so", "Task: B2:4 manifest");
    const two = await empty(root, "feat: two", "task: B2:5 transcoder\nTASK: B2:T9 store\nSigned-off-by: someone <x@example.com>");
    const three = await empty(root, "Task: B2:4 manifest");
    const four = await empty(root, "feat: four", "Task: other", "a paragraph after it");

    const read = await trailersOfCommits(root, [four, one, two, three]);

    expect(read).toEqual([
      { commit: four, subject: "feat: four", names: [], at: AT },
      { commit: one, subject: "feat: one", names: ["B2:4 manifest"], at: AT },
      { commit: two, subject: "feat: two", names: ["B2:5 transcoder", "B2:T9 store"], at: AT },
      { commit: three, subject: "Task: B2:4 manifest", names: [], at: AT },
    ]);
  });

  test("no commit asked for asks git nothing", async () => {
    expect(await trailersOfCommits("/nowhere", [])).toEqual([]);
  });

  test("a range reads the commits git lists for it, newest first", async () => {
    const { root } = await makeTracked();
    const base = await sh(root, ["rev-parse", "HEAD"]);
    const one = await empty(root, "feat: one", "Task: B2:4 manifest");
    const two = await empty(root, "feat: two");

    expect(await trailersOfRange(root, [`${base}..HEAD`])).toEqual([
      { commit: two, subject: "feat: two", names: [], at: AT },
      { commit: one, subject: "feat: one", names: ["B2:4 manifest"], at: AT },
    ]);
  });

  test("a message not yet committed is read by git's own trailer parsing", async () => {
    const { root } = await makeTracked();
    const file = join(root, ".temp", "message.txt");
    await writeFile(file, "feat: x\n\nbody\n\ntask: B2:4 manifest\nTask: other\n");

    expect(await messageNames(root, file)).toEqual(["B2:4 manifest", "other"]);
  });
});

describe("what a commit's names come to", () => {
  test("names of planned tasks are tasks, each once; other alone is other; none is none", async () => {
    const { repo } = await makeTracked();
    const ledger = await new Records(repo).readLedger();

    expect(judgeNames(ledger, ["B2:4 manifest", "B2:T9 store", "B2:4 manifest"])).toEqual({ kind: "tasks", refs: [{ milestone: "B2", task: "4 manifest" }, { milestone: "B2", task: "T9 store" }] });
    expect(judgeNames(ledger, ["other", "other"])).toEqual({ kind: "other" });
    expect(judgeNames(ledger, [])).toEqual({ kind: "none" });
  });

  test("a name is matched whole: a part of an id, another letter case or spaces at its ends name nothing", async () => {
    const { repo } = await makeTracked();
    const ledger = await new Records(repo).readLedger();

    expect(judgeNames(ledger, ["B2:4"])).toEqual({ kind: "left", why: "'4' is not planned in B2" });
    expect(judgeNames(ledger, ["B2:4 Manifest"])).toEqual({ kind: "left", why: "'4 Manifest' is not planned in B2" });
    expect(judgeNames(ledger, ["B2: 4 manifest"])).toEqual({ kind: "left", why: "' 4 manifest' is not planned in B2" });
    expect(judgeNames(ledger, ["b2:4 manifest"])).toEqual({ kind: "left", why: "no milestone 'b2'" });
  });

  test("one name the ledger lacks leaves the whole commit, naming each, and other beside a task is left too", async () => {
    const { repo } = await makeTracked();
    const ledger = await new Records(repo).readLedger();

    expect(judgeNames(ledger, ["B2:4 manifest", "M9:1", "nonsense"])).toEqual({ kind: "left", why: "no milestone 'M9'; 'nonsense' is not MILESTONE:TASK" });
    expect(judgeNames(ledger, ["other", "B2:4 manifest"])).toEqual({ kind: "left", why: "it names other and a task" });
    expect(judgeNames(ledger, ["Other"])).toEqual({ kind: "left", why: "'Other' is not MILESTONE:TASK" });
  });
});
