import { join } from "node:path";
import { z } from "zod";
import { TallyError } from "../errors.ts";
import { commitRecords } from "../records/commit.ts";
import { configSchema, type Config } from "../schema/config.ts";
import { isOperator, type Session } from "../state/sessions.ts";
import { readJson, writeJsonAtomic } from "../store/json.ts";
import { withLock } from "../store/lock.ts";
import { SCRATCH_ROOT } from "../state/scratch.ts";
import { CONFIG_FILE, RECORDS_DIR, type Repo } from "../store/records.ts";
import { writeOpenRunners, type RunnersWritten } from "./runners-again.ts";

type Keyed = Record<string, unknown>;

const MERGED_ONE_LEVEL = "commands";

const keyedSchema = z.record(z.string(), z.unknown());

const isKeyed = (value: unknown): value is Keyed => typeof value === "object" && value !== null && !Array.isArray(value);

function merged(current: Keyed, given: Keyed): Keyed {
  const before = current[MERGED_ONE_LEVEL];
  const after = given[MERGED_ONE_LEVEL];
  return { ...current, ...given, ...(isKeyed(before) && isKeyed(after) ? { [MERGED_ONE_LEVEL]: { ...before, ...after } } : {}) };
}

function dropped(given: unknown, kept: unknown, at = ""): string[] {
  if (Array.isArray(given)) return given.flatMap((item, index) => dropped(item, Array.isArray(kept) ? kept[index] : undefined, `${at}[${index}]`));
  if (!isKeyed(given) || !isKeyed(kept)) return [];
  return Object.entries(given).flatMap(([key, value]) => {
    const path = at === "" ? key : `${at}.${key}`;
    return Object.hasOwn(kept, key) ? dropped(value, kept[key], path) : [path];
  });
}

function refusedOutsideScratch(given: Keyed, stored: unknown): void {
  const root = given["worktreeRoot"];
  if (typeof root !== "string" || root === stored) return;
  const isUnder = root === SCRATCH_ROOT || root.startsWith(`${SCRATCH_ROOT}/`);
  if (!isUnder || root.split("/").includes("..")) throw new TallyError(`worktrees live under ${SCRATCH_ROOT}/, which git ignores; '${root}' is not`);
}

function fitted(candidate: Keyed, given: Keyed): Config {
  const parsed = configSchema.safeParse(candidate);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`);
    throw new TallyError(`the config would not fit its schema, so nothing was written:\n  ${issues.join("\n  ")}`);
  }
  const lost = dropped(given, parsed.data);
  if (lost.length > 0) throw new TallyError(`the config has no place for ${lost.map((key) => `'${key}'`).join(", ")}; nothing was written. Its keys: ${Object.keys(configSchema.shape).join(", ")}`);
  return parsed.data;
}

const REVIEWS = "reviews";

function withReviewsFrom(current: Keyed, given: Keyed, now: Date): Keyed {
  const asked = given[REVIEWS];
  if (!isKeyed(asked) || asked["required"] !== true || asked["from"] !== undefined) return given;
  const held = current[REVIEWS];
  const from = isKeyed(held) && held["required"] === true && typeof held["from"] === "string" ? held["from"] : now.toISOString();
  return { ...given, [REVIEWS]: { ...asked, from } };
}

const RUNNERS_FOLLOW = "commands";

export async function configureRepo(repo: Repo, session: Pick<Session, "track" | "agent">, asked: Keyed, now = new Date()): Promise<{ config: Config; changed: string[]; commit: string | null; runners?: RunnersWritten }> {
  if (!isOperator(repo, session)) throw new TallyError("only an operator session changes the config; a track that wants a change asks a question with question_add");
  const changed = Object.keys(asked);
  if (changed.length === 0) throw new TallyError("changing the config needs at least one of its keys");
  const path = join(repo.root, RECORDS_DIR, CONFIG_FILE);
  const config = await withLock(path, async () => {
    const current = await readJson(path, keyedSchema);
    const given = withReviewsFrom(current, asked, now);
    refusedOutsideScratch(given, current["worktreeRoot"]);
    const candidate = merged(current, given);
    const fitting = fitted(candidate, given);
    await writeJsonAtomic(path, candidate);
    return fitting;
  });
  const commit = await commitRecords(repo, `config changed by ${session.agent}: ${changed.join(", ")}`);
  if (!changed.includes(RUNNERS_FOLLOW)) return { config, changed, commit };
  return { config, changed, commit, runners: await writeOpenRunners(repo) };
}
