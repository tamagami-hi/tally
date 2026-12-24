import { setTimeout as delay } from "node:timers/promises";
import { afterEach } from "vitest";
import "./tmp.ts";

const GONE_WITHIN_MS = 5_000;
const LOOK_EVERY_MS = 20;

const registered: number[] = [];

export function ownGroup(pid: number | undefined): void {
  if (pid !== undefined && pid > 0) registered.push(pid);
}

function isGone(group: number): boolean {
  try {
    process.kill(-group, 0);
    return false;
  } catch (error: unknown) {
    return (error as NodeJS.ErrnoException).code === "ESRCH";
  }
}

afterEach(async () => {
  const groups = registered.splice(0);
  for (const group of groups) {
    try {
      process.kill(-group, "SIGKILL");
    } catch {
      continue;
    }
  }
  const deadline = Date.now() + GONE_WITHIN_MS;
  while (groups.some((group) => !isGone(group)) && Date.now() < deadline) await delay(LOOK_EVERY_MS);
  const left = groups.filter((group) => !isGone(group));
  if (left.length > 0) throw new Error(`the test's process groups are still running after their kill: ${left.join(", ")}`);
});
