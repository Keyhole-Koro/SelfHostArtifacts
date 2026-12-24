import { execFileSync } from "node:child_process";

/** What git says; undefined when that is nothing, as outside a repository. */
export function git(cwd: string, args: string[]): string | undefined {
  try {
    return (
      execFileSync("git", ["-C", cwd, ...args], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 3000,
      }).trim() || undefined
    );
  } catch {
    return undefined;
  }
}

/** The branch one works on, unless it is the repository's main one. */
export function workingBranch(cwd = process.cwd()): string | undefined {
  const branch = git(cwd, ["symbolic-ref", "--short", "-q", "HEAD"]);
  const main = git(cwd, ["symbolic-ref", "--short", "-q", "refs/remotes/origin/HEAD"])?.replace(/^origin\//, "");
  return !branch || branch === main || /^(main|master|develop|trunk)$/.test(branch) ? undefined : branch;
}
