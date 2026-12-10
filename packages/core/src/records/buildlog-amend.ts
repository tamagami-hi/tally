import { TallyError } from "../errors.ts";
import { fieldsOf, type BuildlogFields, type FieldsInput } from "./buildlog-fields.ts";
import { blob } from "./sections.ts";

export interface AmendInput extends FieldsInput {
  group: string;
  milestone: string;
  title?: string | undefined;
  date?: string | undefined;
  markdown?: string | undefined;
  commits?: readonly string[] | undefined;
}

interface Amendable extends BuildlogFields {
  group: string;
  milestone: string;
  title: string;
  date: string;
  markdown: string;
  commits: string[];
}

const ROWS = ["verified", "decided", "corrected", "open"] as const;

const paragraph = (held: string | undefined, added: string): string => (held === undefined || held === "" ? added : `${held}\n\n${added}`);

export function amendedEntry<E extends Amendable>(entry: E, input: AmendInput): E {
  const markdown = blob((input.markdown ?? "").split("\n"));
  const fields = fieldsOf(input);
  const added = [...new Set(input.commits ?? [])].filter((commit) => !entry.commits.includes(commit));
  const title = input.title?.trim();
  if (title === "") throw new TallyError("a build log section's title is a few words, not empty");
  const renamed = title !== undefined && title !== entry.title;
  const redated = input.date !== undefined && input.date !== entry.date;
  const changes = markdown !== "" || Object.keys(fields).length > 0 || added.length > 0 || renamed || redated;
  if (!changes) throw new TallyError(`the amend adds nothing to ${input.group}'s section for ${input.milestone}: give markdown, new commits, a field, a title or a date`);
  const rows = Object.fromEntries(ROWS.flatMap((key) => (fields[key] === undefined ? [] : [[key, [...(entry[key] ?? []), ...fields[key]]]])));
  return {
    ...entry,
    ...(title === undefined ? {} : { title }),
    ...(input.date === undefined ? {} : { date: input.date }),
    markdown: markdown === "" ? entry.markdown : paragraph(entry.markdown, markdown),
    commits: [...entry.commits, ...added],
    ...(fields.built === undefined ? {} : { built: paragraph(entry.built, fields.built) }),
    ...rows,
  };
}
