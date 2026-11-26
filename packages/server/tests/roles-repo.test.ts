import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { ROLE_TOOLS } from "../../mcp/src/roles.ts";
import { sh } from "../../core/tests/support/repo.ts";
import { service } from "./support/service.ts";

interface Answer {
  role: string;
  address: string;
  tools: string[];
  allowedTools: string[];
  clientTools: string[];
  protocol: string;
  agentFile: string;
  lands?: boolean;
}

const LANDING = ["land_start", "land_wait", "land_cancel"];

const toolsLine = (agentFile: string): string[] => (agentFile.split("\n").find((line) => line.startsWith("tools: ")) ?? "").slice("tools: ".length).split(", ");

async function landsNot(root: string): Promise<void> {
  const path = join(root, "docs/records/config.json");
  await writeFile(path, JSON.stringify({ ...JSON.parse(await readFile(path, "utf8")), roles: { builder: { lands: false } } }));
  await sh(root, ["commit", "-q", "-am", "records: who lands"]);
}

const answerAt = async (app: Awaited<ReturnType<typeof service>>["app"], path: string): Promise<Answer> => (await (await app.request(path)).json()) as Answer;

describe("a role for one repository", () => {
  test("answers its own address, and an agent file without the landing tools where its builders do not land", async () => {
    const { app, alpha } = await service();
    await landsNot(alpha.root);

    const builder = await answerAt(app, "/api/r/alpha/roles/builder");

    expect(builder).toMatchObject({ role: "builder", address: "/r/alpha/mcp/builder", tools: ROLE_TOOLS.builder, lands: false });
    expect(builder.allowedTools.some((name) => LANDING.some((tool) => name === `mcp__tally__${tool}`))).toBe(false);
    expect(toolsLine(builder.agentFile).filter((name) => LANDING.some((tool) => name === `mcp__tally__${tool}`))).toEqual([]);
    expect(toolsLine(builder.agentFile)).toContain("mcp__tally__handoff_write");
    expect(builder.protocol).toContain("lands: false");
  });

  test("keeps the landing tools where its builders land, and answers 404 for a repository not listed", async () => {
    const { app } = await service();

    const builder = await answerAt(app, "/api/r/beta/roles/builder");
    const reviewer = await answerAt(app, "/api/r/beta/roles/reviewer");
    const nobody = await app.request("/api/r/nobody/roles/builder");
    const unknown = await app.request("/api/r/beta/roles/tester");

    expect(builder).toMatchObject({ address: "/r/beta/mcp/builder", lands: true });
    expect(toolsLine(builder.agentFile)).toEqual(expect.arrayContaining(LANDING.map((tool) => `mcp__tally__${tool}`)));
    expect(reviewer).toMatchObject({ role: "reviewer", address: "/r/beta/mcp/reviewer" });
    expect(nobody.status).toBe(404);
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toEqual({ error: "no role tester; the roles are builder and reviewer" });
  });

  test("the answer for no repository in particular stays as it was, with the landing tools", async () => {
    const { app, alpha } = await service();
    await landsNot(alpha.root);

    const builder = await answerAt(app, "/api/roles/builder");

    expect(builder.address).toBe("/mcp/builder");
    expect(builder.lands).toBeUndefined();
    expect(builder.allowedTools).toEqual(ROLE_TOOLS.builder.map((tool) => `mcp__tally__${tool}`));
  });
});

describe("the agent file's allow-list", () => {
  test("holds the client's own tools before tally's, and names them in clientTools", async () => {
    const { app } = await service();

    const builder = await answerAt(app, "/api/roles/builder");
    const reviewer = await answerAt(app, "/api/roles/reviewer");

    expect(builder.clientTools).toEqual(["Read", "Write", "Edit", "Bash", "Grep", "Glob"]);
    expect(reviewer.clientTools).toEqual(["Read", "Grep", "Glob", "Bash"]);
    expect(toolsLine(builder.agentFile)).toEqual([...builder.clientTools, ...builder.allowedTools]);
    expect(toolsLine(reviewer.agentFile)).toEqual([...reviewer.clientTools, ...reviewer.allowedTools]);
  });

  test("gives a reviewer no tool that writes a file", async () => {
    const { app } = await service();

    const reviewer = await answerAt(app, "/api/roles/reviewer");

    expect(toolsLine(reviewer.agentFile).filter((name) => ["Write", "Edit", "MultiEdit", "NotebookEdit"].includes(name))).toEqual([]);
  });
});
