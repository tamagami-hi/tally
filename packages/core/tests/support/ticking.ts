import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { writeTicketFiles } from "../../src/land/ticket-files.ts";
import { advance } from "../../src/land/turn.ts";
import type { Repo } from "../../src/store/records.ts";

const TICK_MS = 100;

export interface Ran {
  code: number;
  out: string;
  err: string;
}

export function running(command: string): Promise<Ran> {
  return new Promise((done) => {
    const child = spawn("sh", ["-c", command]);
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (err += chunk.toString()));
    child.on("close", (code) => done({ code: code ?? -1, out, err }));
  });
}

export function ticking(repo: Repo): () => Promise<void> {
  let going = true;
  const loop = (async () => {
    while (going) {
      await advance(repo);
      await writeTicketFiles(repo);
      await delay(TICK_MS);
    }
  })();
  return async () => {
    going = false;
    await loop;
  };
}
