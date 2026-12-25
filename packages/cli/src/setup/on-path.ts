import { spawnSync } from "node:child_process";

/** Whether this computer has a program of this name. */
export function onPath(program: string): boolean {
  const probe =
    process.platform === "win32" ? spawnSync("where", [program]) : spawnSync("sh", ["-c", `command -v ${program}`]);
  return probe.status === 0;
}
