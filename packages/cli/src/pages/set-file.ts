import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SET_FILE, setFileSchema } from "@artifact/shared";
import { ArtifactError } from "../error.ts";

/** What artifact-set.json in this folder says of its pages. */
export function readSetFile(dir: string) {
  const path = join(dir, SET_FILE);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    throw new ArtifactError(`${path} is not JSON: ${(e as Error).message}`, "bad_set");
  }
  const { data, error } = setFileSchema.safeParse(raw);
  if (error) {
    const why = error.issues.map((i) => `${i.path.join(".") || "(top)"}: ${i.message}`).join("; ");
    throw new ArtifactError(`${path}: ${why}`, "bad_set");
  }
  return data;
}
