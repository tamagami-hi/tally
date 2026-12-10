import { statfs } from "node:fs/promises";
import { dirname } from "node:path";
import { TallyError } from "../errors.ts";

export type FreeSpace = (path: string) => Promise<number | undefined>;

const MIB = 1024 * 1024;
const FLOOR_MB = 1024;
export const KEEP_FLOOR_BYTES = FLOOR_MB * MIB;

export async function freeSpaceAt(path: string): Promise<number | undefined> {
  for (let at = path; ; at = dirname(at)) {
    try {
      const info = await statfs(at);
      return info.bavail * info.bsize;
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT" || dirname(at) === at) return undefined;
    }
  }
}

async function readFree(freeSpace: FreeSpace, path: string): Promise<number | undefined> {
  try {
    return await freeSpace(path);
  } catch {
    return undefined;
  }
}

export interface Keeping {
  track: string;
  scratch: string;
  closed: string;
  bytes: number;
}

export const uncheckedAt = (closed: string): string => `the free space at ${closed} could not be read, so the notes were kept without the check`;

export async function assertRoomToKeep(keeping: Keeping, freeSpace: FreeSpace): Promise<string | undefined> {
  const free = await readFree(freeSpace, keeping.closed);
  if (free === undefined) return uncheckedAt(keeping.closed);
  if (free - keeping.bytes >= KEEP_FLOOR_BYTES) return undefined;
  const copy = Math.ceil(keeping.bytes / MIB);
  const left = Math.max(0, Math.floor(free / MIB));
  throw new TallyError(`keeping the notes of track ${keeping.track} would copy ${copy} MB where ${left} MB are free, and tally leaves at least ${FLOOR_MB} MB free on that disk; free space there, or delete from ${keeping.scratch}/ what need not be kept, then close the track again`);
}
