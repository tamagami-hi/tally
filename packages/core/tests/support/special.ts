import { execFile, spawnSync } from "node:child_process";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export const IS_ROOT = process.getuid?.() === 0;

export const HAS_NO_MKFIFO = spawnSync("mkfifo", ["--version"]).error !== undefined;

export async function pipe(path: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await run("mkfifo", [path]);
}

export async function unreadable(path: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, "locked\n");
  await chmod(path, 0o000);
}
