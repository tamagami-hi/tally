import { z } from "zod";
import { whoSchema, type Exact } from "./kept.ts";

export const TRACKS_FILE = "tracks.json";
export const DEFAULT_WORKTREE_ROOT = ".temp/worktrees";
export const TRACK_BRANCH_PREFIX = "track/";

export const openedTrackSchema = z.looseObject({
  name: z.string().min(1),
  branch: z.string().min(1),
  worktree: z.string().min(1),
  parent: z.string().min(1).optional(),
  on: z.string().min(1).optional(),
  purpose: z.string().min(1),
  paths: z.array(z.string().min(1)).optional(),
  openedBy: whoSchema,
  openedAt: z.string(),
  closedAt: z.string().optional(),
  closedBy: whoSchema.optional(),
  closedWhy: z.string().optional(),
  keptFolders: z.array(z.string().min(1)).optional(),
  widened: z.array(z.looseObject({ paths: z.array(z.string().min(1)), by: whoSchema, at: z.string() })).optional(),
});

export const tracksFileSchema = z.looseObject({
  schema: z.literal(1),
  tracks: z.array(openedTrackSchema).default([]),
});

export type OpenedTrack = Exact<z.infer<typeof openedTrackSchema>>;
export type TracksFile = Exact<z.infer<typeof tracksFileSchema>>;
