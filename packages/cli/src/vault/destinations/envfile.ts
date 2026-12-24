import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { ArtifactError } from "../../error.ts";
import { writePrivateFile } from "../../profile.ts";
import { valueAsText } from "../value.ts";
import type { Destination, SpecOf } from "./destination.ts";

/** A line of an env file on this computer: the one destination that leaves the value readable here (see ../plaintext.ts). */

/** The person approves a plaintext copy in this file, not wherever a link in its place points. */
function refuseLink({ path }: SpecOf<"envfile">): void {
  let to = "nothing";
  try {
    if (!lstatSync(path).isSymbolicLink()) return;
  } catch {
    return; // not there yet
  }
  try {
    to = realpathSync(path);
  } catch {
    // what it points to is not there
  }
  throw new ArtifactError(
    `${path} is a symbolic link (to ${to}); an env file target is written only as a file of its own.`,
    "bad_target",
  );
}

/** Writes `KEY=value` into a 0600 env file, replacing the existing line or appending one. */
export function writeEnvLine(path: string, key: string, value: string): { created: boolean } {
  const quoted = /[\s#"'\\]/.test(value) || value === "" ? JSON.stringify(value) : value;
  const line = `${key}=${quoted}`;
  const exists = existsSync(path);
  const text = exists ? readFileSync(path, "utf8") : "";
  const lines = text.split(/\r?\n/);
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  const index = lines.findIndex((l) => new RegExp(`^(export\\s+)?${key}\\s*=`).test(l));
  if (index >= 0) lines[index] = line;
  else lines.push(line);
  writePrivateFile(path, lines.join("\n") + "\n");
  return { created: !exists };
}

export const envfile = {
  check: refuseLink,

  async deliver(spec, value) {
    const { path, key } = spec;
    const text = valueAsText(value, "an env file");
    if (text.includes("\n"))
      throw new ArtifactError(
        "An env file line cannot hold a value with line breaks; use --out <file> instead.",
        "bad_value",
      );
    refuseLink(spec);
    const { created } = writeEnvLine(path, key, text);
    const back = readFileSync(path, "utf8")
      .split(/\r?\n/)
      .some((l) => l === `${key}=${text}` || l === `${key}=${JSON.stringify(text)}`);
    // No remote ref: a file names nothing, and a hash of the value would let whoever sees the record
    // (the agent, the Worker) test guesses of a weak value.
    return { verified: back, note: created ? "file created" : undefined };
  },
} satisfies Destination<"envfile">;
