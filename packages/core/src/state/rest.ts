import { z } from "zod";
import { statePath } from "../land/paths.ts";
import { safeName } from "../records/handoffs.ts";
import type { Repo } from "../store/records.ts";
import { StateFile } from "./file.ts";

const failedSchema = z.object({ firstAt: z.string(), lastAt: z.string(), tries: z.number().int().min(1), firstError: z.string(), lastError: z.string() });

const restSchema = z.object({ endedAt: z.string().optional(), told: z.string().optional(), failed: failedSchema.optional() });

export type Rest = z.infer<typeof restSchema>;

export type Failed = z.infer<typeof failedSchema>;

const restFile = (repo: Pick<Repo, "stateDir">, track: string): StateFile<Rest> => new StateFile(statePath(repo, "tracks", `${safeName(track)}.json`), restSchema, () => ({}));

export const readRest = (repo: Pick<Repo, "stateDir">, track: string): Promise<Rest> => restFile(repo, track).read();

export const stampRest = (repo: Pick<Repo, "stateDir">, track: string, now: Date): Promise<void> => restFile(repo, track).update(({ failed: _failed, ...rest }) => ({ value: { ...rest, endedAt: now.toISOString() }, result: undefined }));

export const markTold = (repo: Pick<Repo, "stateDir">, track: string, told: string): Promise<void> => restFile(repo, track).update((rest) => ({ value: { ...rest, told }, result: undefined }));

const failedAgain = (failed: Failed | undefined, error: string, at: string): Failed => (failed === undefined ? { firstAt: at, lastAt: at, tries: 1, firstError: error, lastError: error } : { ...failed, lastAt: at, tries: failed.tries + 1, lastError: error });

export const markFailed = (repo: Pick<Repo, "stateDir">, track: string, error: string, now: Date): Promise<Failed> => restFile(repo, track).update((rest) => {
  const failed = failedAgain(rest.failed, error, now.toISOString());
  return { value: { ...rest, failed }, result: failed };
});

export const clearRest = (repo: Pick<Repo, "stateDir">, track: string): Promise<void> => restFile(repo, track).update(() => ({ value: {}, result: undefined }));
