import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { contentTypeFor, invalidPathReason, MAX_FILE_BYTES } from "@artifact/shared";
import { sha256Hex } from "../bytes.ts";
import { ArtifactError } from "../error.ts";

/** A file of this computer that is to be published. */
export interface LocalFile {
  /** Its path among the files of the page. */
  published: string;
  bytes: Buffer;
  sha256: string;
}

export interface LeftOut {
  /** What is in the folder and is not published, as a page cannot have it. */
  left_out?: string[];
}

/**
 * The files of a folder that can be published, by their paths in it. Nothing is said of hidden files and node_modules,
 * nor of the paths that something else is published as.
 */
export function filesIn(dir: string, taken: string[] = []): { files: string[] } & LeftOut {
  const files: string[] = [];
  const left_out: string[] = [];
  const look = (folder: string) => {
    for (const entry of readdirSync(join(dir, folder), { withFileTypes: true })) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const path = `${folder}${entry.name}`;
      if (entry.isDirectory()) look(`${path}/`);
      else if (entry.isFile() && contentTypeFor(entry.name)) files.push(path);
      // A link is not followed: it can lead to anything on this computer.
      else if (!taken.includes(path)) left_out.push(entry.isSymbolicLink() ? `${path} (a link)` : path);
    }
  };
  look("");
  return { files, ...(left_out.length && { left_out }) };
}

const MOST_NAMED = 10;

/** The line that says so, if there is anything to say. */
export function leftOutLine({ left_out: names = [] }: LeftOut): string[] {
  const more = names.length - MOST_NAMED;
  const named = names.slice(0, MOST_NAMED).join(", ") + (more > 0 ? `, and ${more} more` : "");
  return names.length ? [`Not published, as a page cannot have them: ${named}`] : [];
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
