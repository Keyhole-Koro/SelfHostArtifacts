import { execFileSync } from "node:child_process";
import { ArtifactError } from "../error.ts";

/** What GitHub's own command answers. `input` is what gh reads with `--input -`: it is seen in no list of processes. */
export function gh(args: string[], input = ""): string {
  try {
    return execFileSync("gh", args, {
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      input,
      stdio: ["pipe", "pipe", "pipe"],
    });
  } catch (e) {
    const err = e as { code?: string; stderr?: string; message: string };
    throw new ArtifactError(
      err.code === "ENOENT"
        ? "This needs GitHub's command line, gh: https://cli.github.com"
        : `gh says: ${(err.stderr || err.message).trim()}`,
      "gh",
    );
  }
}
