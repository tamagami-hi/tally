import { z } from "zod";
import { landingLineIssue, linesSchema } from "./lines.ts";

const isBranchName = (name: string): boolean => !name.startsWith("-") && !/\s/.test(name);
const branchName = z.string().min(1).refine(isBranchName, "a branch name neither begins with - nor holds a space");

export const trackSchema = z.object({
  name: z.string().min(1),
  worktree: z.string().min(1),
  branch: branchName,
  test: z.array(z.string()).min(1).optional(),
  paths: z.array(z.string().min(1)).optional(),
  parent: z.string().min(1).optional(),
  on: z.string().min(1).optional(),
});

export const checkSchema = z.object({
  name: z.string().min(1),
  command: z.array(z.string()).min(1),
  paths: z.array(z.string().min(1)).min(1),
});

const staysInWorktree = (path: string): boolean => !path.startsWith("/") && !path.split("/").includes("..");

const GIT_DIR = ".git";

const isOwnFolder = (path: string): boolean => staysInWorktree(path) && path.split("/").find((part) => part !== "" && part !== ".") !== GIT_DIR;

export const landingSchema = z.object({
  link: z.array(z.string().min(1).refine(staysInWorktree, "a landing link must be relative to the worktree")).optional(),
  env: z.record(z.string(), z.string()).optional(),
  tip: z.enum(["allowed", "never"]).optional(),
  stop: z.array(z.string().min(1)).min(1).optional(),
  line: z.string().min(1).optional(),
});

export const MOST_TOTALS = 8;
export const MOST_TOTALS_PATTERN = 200;

const compiles = (source: string): boolean => {
  try {
    return new RegExp(source) instanceof RegExp;
  } catch {
    return false;
  }
};

const groupsIn = (source: string): number => (new RegExp(`(?:${source})|`).exec("")?.length ?? 1) - 1;

const totalsPattern = z
  .string()
  .min(1)
  .max(MOST_TOTALS_PATTERN, `a totals pattern holds at most ${MOST_TOTALS_PATTERN} characters`)
  .refine(compiles, "a totals pattern does not compile as a regular expression")
  .refine((source) => !compiles(source) || groupsIn(source) === 1, "a totals pattern has exactly one group, which captures the number");

export const totalsSchema = z.object({ failed: totalsPattern, passed: totalsPattern.optional(), ignored: totalsPattern.optional() });

export const stageSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  weight: z.number().int().positive(),
});

export const CONTEXT_AS_RECORDS = "records";

export const configSchema = z.object({
  schema: z.literal(1),
  name: z.string().min(1),
  mainBranch: branchName.default("main"),
  docsDir: z.string().min(1).default("docs"),
  extraDocs: z.array(z.string().min(1)).optional(),
  worktreeRoot: z.string().min(1).refine(isOwnFolder, "worktreeRoot is a folder inside the repository, given relative to it, and not under .git").optional(),
  tracks: z.array(trackSchema).superRefine((tracks, context) => {
    const seen = new Set<string>();
    for (const track of tracks) {
      if (seen.has(track.name)) context.addIssue({ code: "custom", message: `track ${track.name} is listed twice` });
      seen.add(track.name);
    }
  }),
  stages: z.array(stageSchema),
  commands: z.object({
    test: z.array(z.string()).min(1),
    env: z.record(z.string(), z.string()).default({}),
    unset: z.array(z.string()).default([]),
    tmpdir: z.string().optional(),
    landing: landingSchema.optional(),
    checks: z.array(checkSchema).optional(),
    totals: z.array(totalsSchema).min(1).max(MOST_TOTALS, `commands.totals holds at most ${MOST_TOTALS} entries`).optional(),
    lines: linesSchema.optional(),
  }).superRefine((commands, context) => {
    const issue = landingLineIssue(commands.lines, commands.landing?.line);
    if (issue !== undefined) context.addIssue({ code: "custom", path: ["landing", "line"], message: issue });
  }),
  fingerprint: z.object({
    paths: z.array(z.string()).min(1),
    exclude: z.array(z.string()).default([]),
  }),
  identity: z.object({ name: z.string().min(1), email: z.string().min(1) }),
  records: z
    .object({
      dir: z.string().min(1).default("docs/records"),
      commitPrefix: z.string().min(1).default("records:"),
      commit: z.boolean().default(true),
      batch: z.boolean().optional(),
      commitAt: z.literal("phase").optional(),
    })
    .default({ dir: "docs/records", commitPrefix: "records:", commit: true }),
  locks: z.array(z.string().min(1)).optional(),
  sessions: z.object({ idleMinutes: z.number().positive(), operatorIdleMinutes: z.number().positive().optional() }).optional(),
  worktrees: z.object({ idleMinutes: z.number().positive().optional(), keep: z.boolean().optional() }).optional(),
  context: z.literal(CONTEXT_AS_RECORDS).optional(),
  reviews: z.object({ required: z.boolean(), from: z.iso.datetime({ offset: true }).optional() }).optional(),
  questions: z.object({ nudgeDays: z.number().int().positive() }).optional(),
  roles: z.object({ builder: z.object({ lands: z.boolean().optional() }).optional() }).optional(),
  releases: z.object({ notes: z.string().min(1).refine((path) => staysInWorktree(path) && path.includes("{version}"), "releases.notes is a path from the root with {version} in it, such as docs/releases/{version}.md") }).optional(),
});

export type Config = z.infer<typeof configSchema>;

export const keepsContextAsRecords = (config: Pick<Config, "context">): boolean => config.context === CONTEXT_AS_RECORDS;

export const buildersLand = (config: Pick<Config, "roles">): boolean => config.roles?.builder?.lands !== false;

export const UNUSED_LOCKS = "its config's locks key is read and no longer used: the named locks left with 0.15.0; commands.lines names a build line";

export const unusedKeysNote = (config: Pick<Config, "locks">): string | undefined => (config.locks === undefined ? undefined : UNUSED_LOCKS);
export type Track = z.infer<typeof trackSchema>;
export type Check = z.infer<typeof checkSchema>;
export type Landing = z.infer<typeof landingSchema>;
export type Stage = z.infer<typeof stageSchema>;
export type OwnTotals = z.infer<typeof totalsSchema>;
