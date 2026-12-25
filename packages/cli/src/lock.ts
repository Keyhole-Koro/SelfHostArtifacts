import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { pause } from "./pause.ts";

/** Runs `task` while no other command holds the lock: a file that has the number of the holder's process in it. */
export async function alone<T>(lock: string, task: () => T | Promise<T>): Promise<T> {
  mkdirSync(dirname(lock), { recursive: true, mode: 0o700 });
  while (!take(lock)) await pause(50);
  try {
    return await task();
  } finally {
    rmSync(lock, { force: true });
  }
}

function take(lock: string): boolean {
  try {
    writeFileSync(lock, String(process.pid), { flag: "wx", mode: 0o600 });
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    if (isLeftBehind(lock)) rmSync(lock, { force: true });
    return false;
  }
}

/** By a command that was stopped, or that has been at it for a minute: nobody has to wait longer than that. */
function isLeftBehind(lock: string): boolean {
  try {
    if (Date.now() - statSync(lock).mtimeMs > 60_000) return true;
    process.kill(Number(readFileSync(lock, "utf8")), 0); // only asks for the process
    return false;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ESRCH";
  }
}
