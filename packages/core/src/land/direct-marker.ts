import type { Session } from "../state/sessions.ts";
import type { Repo } from "../store/records.ts";
import { unmark } from "./marker.ts";
import { recordLanding, type LandingRecord, type LandingTarget } from "./record.ts";
import { landTrack, type LandDeps, type Landed, type LandOptions } from "./run.ts";

export { markLanding } from "./marker.ts";

export async function landAndRecord(repo: Repo, options: LandOptions, deps: LandDeps, target: LandingTarget, session?: Session): Promise<{ landed: Landed; recording: LandingRecord }> {
  const landed = await landTrack(repo, { ...options, withTarget: true }, deps);
  try {
    return { landed, recording: await recordLanding(repo, landed, target, session) };
  } finally {
    await unmark(landed.marker);
  }
}
