import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { contentTypeFor, invalidPathReason, MAX_FILE_BYTES } from "@artifact/shared";
import { sha256Hex } from "../client.ts";
import { ArtifactError } from "../error.ts";

/** A file of this computer that is to be published. */
export interface LocalFile {
  /** Its path among the files of the page. */
  published: string;
  bytes: Buffer;
  sha256: string;
}

/** The files of a folder that can be published, by their paths in it. */
export function filesIn(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith(".") || entry.name === "node_modules") return [];
    if (entry.isDirectory()) return filesIn(join(dir, entry.name)).map((path) => `${entry.name}/${path}`);
    return entry.isFile() && contentTypeFor(entry.name) ? [entry.name] : [];
  });
}

export function readLocal(published: string, local: string): LocalFile {
  const reason = invalidPathReason(published);
  if (reason) throw new ArtifactError(`${published}: ${reason}`, "bad_path");
  let size: number;
  try {
    const stat = statSync(local);
    if (!stat.isFile()) throw new ArtifactError(`${local} is not a file.`, "not_found");
    size = stat.size;
  } catch (e) {
    if (e instanceof ArtifactError) throw e;
    throw new ArtifactError(`${local} does not exist.`, "not_found");
  }
  if (size > MAX_FILE_BYTES)
    throw new ArtifactError(`A file may be at most 25MB; ${published} is ${Math.ceil(size / 1048576)}MB.`, "too_large");
  const bytes = readFileSync(local);
  return { published, bytes, sha256: sha256Hex(bytes) };
}

/** The files of a version as the site wants them told: where each is published, and its content by its hash. */
export const byHash = (files: LocalFile[]): Record<string, string> =>
  Object.fromEntries(files.map((f) => [f.published, `sha256:${f.sha256}`]));
