import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import util from "node:util";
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

/**
 * What a line cannot hold. Node, dotenv and Docker's --env-file all take a value without quotes as it is, but not these,
 * and there is no way around that: Docker knows neither quotes nor escapes.
 */
const UNFIT: [RegExp, string][] = [
  [/[\r\n\u2028\u2029]/, "with line breaks"], // to dotenv the last two are line breaks as well
  [/#/, "with a # in it, where Node and dotenv end it"],
  [/^\s|\s$/, "with white space at its start or end"],
  [/^["'`]/, "that begins with a quotation mark"],
];

/** Writes `KEY=value` into a 0600 file: in place of the last line of this key, which is the one that is read, or at the end. */
function writeLine(path: string, key: string, value: string): { created: boolean } {
  const exists = existsSync(path);
  const lines = exists ? readFileSync(path, "utf8").split(/\r?\n/) : [];
  if (lines.at(-1) === "") lines.pop();
  const last = lines.findLastIndex((line) => new RegExp(`^\\s*(export\\s+)?${key}\\s*=`).test(line));
  lines[last < 0 ? lines.length : last] = `${key}=${value}`;
  writePrivateFile(path, `${lines.join("\n")}\n`);
  return { created: !exists };
}

export const envfile = {
  check: refuseLink,

  async deliver(spec, value) {
    const { path, key } = spec;
    const text = valueAsText(value, "an env file");
    const why = UNFIT.find(([pattern]) => pattern.test(text))?.[1];
    if (why)
      throw new ArtifactError(`An env file line cannot hold a value ${why}; use --out <file> instead.`, "bad_value");
    refuseLink(spec);
    const { created } = writeLine(path, key, text);
    const read = util.parseEnv?.(readFileSync(path, "utf8")); // not in Node before 20.12
    const verified = read?.[key] === text;
    const hidden =
      read && !verified
        ? "Node reads something else there: a line above may have a quotation mark that is not closed"
        : undefined;
    // No remote ref: a file names nothing, and a hash of the value would let whoever sees the record
    // (the agent, the Worker) test guesses of a weak value.
    return { verified, note: hidden ?? (created ? "file created" : undefined) };
  },
} satisfies Destination<"envfile">;
