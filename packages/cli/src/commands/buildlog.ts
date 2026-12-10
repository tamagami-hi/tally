import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { TallyError, appendBuildlog, readBuildlog, renderBuildlog, type Repo } from "@tally/core";
import { flag, list, parse, text } from "../args.ts";
import type { IO } from "../io.ts";

export async function buildlogCommand(repo: Repo, argv: readonly string[], io: IO): Promise<number> {
  const [verb, ...rest] = argv;
  switch (verb) {
    case "render": {
      const parsed = parse(rest, { group: { type: "string" } });
      const group = text(parsed, "group");
      if (group === undefined) throw new TallyError("buildlog render needs --group", 2);
      io.out(renderBuildlog(await readBuildlog(repo), group).replace(/\n$/, ""));
      return 0;
    }
    case "append":
      return appendCommand(repo, rest, io);
    default:
      throw new TallyError(`tally buildlog: unknown verb '${verb ?? ""}'; use render or append`, 2);
  }
}

const APPEND_OPTIONS = { amend: { type: "boolean" }, group: { type: "string" }, milestone: { type: "string" }, title: { type: "string" }, date: { type: "string" }, file: { type: "string" }, commit: { type: "string", multiple: true } } as const;

async function appendCommand(repo: Repo, rest: readonly string[], io: IO): Promise<number> {
  const parsed = parse(rest, APPEND_OPTIONS);
  const amend = flag(parsed, "amend");
  const [group, milestone, title, date, file] = ["group", "milestone", "title", "date", "file"].map((name) => text(parsed, name));
  if (amend && (group === undefined || milestone === undefined)) throw new TallyError("buildlog append --amend needs --group and --milestone, and adds what --file, --commit, --title and --date give", 2);
  if (!amend && (group === undefined || milestone === undefined || title === undefined || date === undefined || file === undefined)) {
    throw new TallyError("buildlog append needs --group, --milestone, --title, --date and --file <body.md>", 2);
  }
  const markdown = file === undefined ? undefined : await readFile(resolve(io.cwd, file), "utf8");
  const { entry, commit } = await appendBuildlog(repo, { group: group ?? "", milestone: milestone ?? "", title, date, markdown, commits: list(parsed, "commit"), amend });
  io.out(`${entry.group} build log: ${entry.milestone}. ${entry.title}, ${entry.date}${amend ? ", amended" : ""}`);
  if (commit !== null) io.out(`records: ${commit}`);
  return 0;
}
