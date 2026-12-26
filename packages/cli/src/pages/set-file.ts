import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { OLD_SET_FILE, SET_FILE, setFileSchema } from "@rolltop/shared";
import { CommandError } from "../error.ts";

/** What the set file in this folder says of its pages. */
export function readSetFile(dir: string) {
  const path = join(dir, existsSync(join(dir, SET_FILE)) ? SET_FILE : OLD_SET_FILE);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    throw new CommandError(`${path} is not JSON: ${(e as Error).message}`, "bad_set");
  }
  const { data, error } = setFileSchema.safeParse(raw);
  if (error) {
    const why = error.issues.map((i) => `${i.path.join(".") || "(top)"}: ${i.message}`).join("; ");
    throw new CommandError(`${path}: ${why}`, "bad_set");
  }
  return data;
}
