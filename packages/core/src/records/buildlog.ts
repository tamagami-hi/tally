import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { TallyError } from "../errors.ts";
import { assertCurrent, type Repo } from "../store/records.ts";
import { readJson, writeJsonAtomic } from "../store/json.ts";
import { withLock } from "../store/lock.ts";
import { commitRecords } from "./commit.ts";
import { amendedEntry, type AmendInput } from "./buildlog-amend.ts";
import { FIELD_NAMES, buildlogFields, fieldBlocks, fieldsOf } from "./buildlog-fields.ts";
import { blob } from "./sections.ts";
import type { Exact } from "../schema/kept.ts";
import { refuseArchived } from "./still-planned.ts";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const HEADING = /^## (.+?)\. (.+), (\d{4}-\d{2}-\d{2})$/;
const SHAPE = "## <milestone>. <title>, <YYYY-MM-DD>";
const NEEDS_BODY = `a build log entry needs a body: its markdown, or one of ${FIELD_NAMES.slice(0, -1).join(", ")} and ${FIELD_NAMES.at(-1)}`;

export const buildlogEntrySchema = z.looseObject({
  group: z.string().min(1),
  milestone: z.string().min(1),
  title: z.string().min(1),
  date: z.string().regex(DATE),
  markdown: z.string(),
  commits: z.array(z.string().min(7)).default([]),
  ...buildlogFields,
});

export const buildlogFileSchema = z.looseObject({
  schema: z.literal(1),
  preambles: z.array(z.looseObject({ group: z.string().min(1), markdown: z.string() })).default([]),
  entries: z.array(buildlogEntrySchema).default([]),
});

export type BuildlogEntry = Exact<z.infer<typeof buildlogEntrySchema>>;
export type BuildlogFile = Exact<z.infer<typeof buildlogFileSchema>>;

export const buildlogPath = (repo: Repo): string => join(repo.recordsDir, "buildlog.json");

export function parseBuildlog(text: string, group: string): { preamble: string; entries: BuildlogEntry[] } {
  const lines = text.endsWith("\n") ? text.slice(0, -1).split("\n") : text.split("\n");
  const headings = lines.map((line, index) => ({ line, index })).filter(({ line }) => line.startsWith("## "));
  const entries = headings.map(({ line, index }, n) => {
    const match = HEADING.exec(line);
    if (match === null) throw new TallyError(`line ${index + 1}: '${line}' is not '${SHAPE}'`);
    const [, milestone = "", title = "", date = ""] = match;
    const end = headings[n + 1]?.index ?? lines.length;
    return { group, milestone, title, date, markdown: blob(lines.slice(index + 1, end)), commits: [] };
  });
  return { preamble: blob(lines.slice(0, headings[0]?.index ?? lines.length)), entries };
}

const heading = (entry: BuildlogEntry): string => `## ${entry.milestone}. ${entry.title}, ${entry.date}`;

export function renderBuildlog(file: BuildlogFile, group: string): string {
  const preamble = file.preambles.find((p) => p.group === group);
  const entries = file.entries.filter((e) => e.group === group);
  if (preamble === undefined && entries.length === 0) {
    const known = [...new Set([...file.preambles.map((p) => p.group), ...file.entries.map((e) => e.group)])].sort();
    throw new TallyError(`no build log for group '${group}'; known: ${known.join(", ") || "none"}`);
  }
  const blocks = [preamble?.markdown ?? `# ${group}: build log`, ...entries.map((e) => [heading(e), ...(e.markdown === "" ? [] : [e.markdown]), ...fieldBlocks(e)].join("\n\n"))];
  return `${blocks.join("\n\n")}\n`;
}

export async function readBuildlog(repo: Repo): Promise<BuildlogFile> {
  try {
    return await readJson(buildlogPath(repo), buildlogFileSchema);
  } catch (error: unknown) {
    if (error instanceof TallyError && error.message.endsWith("does not exist")) return { schema: 1, preambles: [], entries: [] };
    throw error;
  }
}

async function update<R>(repo: Repo, change: (file: BuildlogFile) => { file: BuildlogFile; result: R } | Promise<{ file: BuildlogFile; result: R }>): Promise<R> {
  assertCurrent(repo);
  const path = buildlogPath(repo);
  return withLock(path, async () => {
    const { file, result } = await change(await readBuildlog(repo));
    await writeJsonAtomic(path, buildlogFileSchema.parse(file));
    return result;
  });
}

export async function importBuildlog(repo: Repo, file: string, group: string): Promise<{ entries: number; commit: string | null }> {
  const text = await readFile(file, "utf8");
  let parsed: { preamble: string; entries: BuildlogEntry[] };
  try {
    parsed = parseBuildlog(text, group);
  } catch (error: unknown) {
    throw new TallyError(`${file} ${error instanceof Error ? error.message : String(error)}`);
  }
  if (renderBuildlog({ schema: 1, preambles: [{ group, markdown: parsed.preamble }], entries: parsed.entries }, group) !== text) throw new TallyError(`${file} does not render back as it is; refusing to import a lossy read`);
  await update(repo, (current) => ({
    file: {
      ...current,
      schema: 1,
      preambles: [...current.preambles.filter((p) => p.group !== group), { group, markdown: parsed.preamble }],
      entries: [...current.entries.filter((e) => e.group !== group), ...parsed.entries],
    },
    result: undefined,
  }));
  const commit = await commitRecords(repo, `import ${group}'s build log`);
  return { entries: parsed.entries.length, commit };
}

export interface AppendInput extends AmendInput {
  amend?: boolean | undefined;
}

type Appended = { entry: BuildlogEntry; commit: string | null };

const isSection = (input: Pick<AppendInput, "group" | "milestone">) => (entry: BuildlogEntry): boolean => entry.group === input.group && entry.milestone === input.milestone;

function assertDate(date: string | undefined): void {
  if (date !== undefined && !DATE.test(date)) throw new TallyError(`the date must be YYYY-MM-DD, not '${date}'`);
}

async function amendBuildlog(repo: Repo, input: AppendInput): Promise<Appended> {
  assertDate(input.date);
  const entry = await update(repo, async (current) => {
    await refuseArchived(repo, input.milestone);
    const held = current.entries.find(isSection(input));
    if (held === undefined) throw new TallyError(`${input.group}'s build log has no section for ${input.milestone} to amend; leave amend out to add one`);
    const amended = amendedEntry(held, input);
    return { file: { ...current, entries: current.entries.map((one) => (one === held ? amended : one)) }, result: amended };
  });
  return { entry, commit: await commitRecords(repo, `${input.group} build log: ${input.milestone} amended`) };
}

export async function appendBuildlog(repo: Repo, input: AppendInput): Promise<Appended> {
  if (input.amend === true) return amendBuildlog(repo, input);
  const { title, date } = input;
  if (title === undefined || date === undefined) throw new TallyError("a new section needs a title and a date; with amend: true they may be left out");
  assertDate(date);
  const markdown = blob((input.markdown ?? "").split("\n"));
  const fields = fieldsOf(input);
  if (markdown === "" && Object.keys(fields).length === 0) throw new TallyError(NEEDS_BODY);
  const entry: BuildlogEntry = { group: input.group, milestone: input.milestone, title, date, markdown, commits: [...(input.commits ?? [])], ...fields };
  await update(repo, async (current) => {
    await refuseArchived(repo, input.milestone);
    if (current.entries.some(isSection(input))) throw new TallyError(`${input.group}'s build log already has a section for ${input.milestone}; give amend: true to add to it`);
    return { file: { ...current, entries: [...current.entries, entry] }, result: undefined };
  });
  const commit = await commitRecords(repo, `${input.group} build log: ${input.milestone}`);
  return { entry, commit };
}
