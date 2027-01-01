import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { type IssueDetail, MAX_ISSUE_FILE_BYTES } from "@codesk/shared";
import { sha256Hex } from "../bytes.ts";
import { type Session, session, signedFetch, signedJson, uploadMissing } from "../client.ts";
import { CommandError } from "../error.ts";

/** Keeps a picture for the issues of a project. Returns the address that shows it in their texts. */
export async function keepPicture(s: Session, project: string, name: string, bytes: Uint8Array): Promise<string> {
  const sha256 = sha256Hex(bytes);
  await uploadMissing(s, [{ sha256, bytes }]);
  return (await signedJson<{ path: string }>(s, "POST", "/api/v1/issues/files", { project, sha256, name })).path;
}

/** Reads a picture, or says why it cannot be one. */
export function readPicture(file: string): Uint8Array {
  const local = resolve(file);
  let size: number;
  try {
    size = statSync(local).size;
  } catch {
    throw new CommandError(`The picture ${local} does not exist.`, "not_found");
  }
  if (size > MAX_ISSUE_FILE_BYTES)
    throw new CommandError(
      `A picture in an issue is at most ${MAX_ISSUE_FILE_BYTES / 1048576}MB; ${basename(local)} is ${Math.ceil(size / 1048576)}MB.`,
      "too_large",
    );
  return readFileSync(local);
}

/** A picture that the site keeps: the file as it was named, and the address that shows it. */
export interface Picture {
  file: string;
  path: string;
}

/**
 * Gives the site pictures for the texts of a project's issues. Only files that are named here are sent, never one that
 * a text happens to name, and none of them when one cannot be read.
 */
export async function uploadPictures(project: string, files: string[]): Promise<Picture[]> {
  const s = session();
  const read = files.map((file) => ({ file, name: basename(resolve(file)), bytes: readPicture(file) }));
  const kept: Picture[] = [];
  for (const { file, name, bytes } of read) kept.push({ file, path: await keepPicture(s, project, name, bytes) });
  return kept;
}

/**
 * Puts pictures where a text shows them, by name or path: ![what it shows](shot.png), or href="shot.png" in a drawing. One
 * that it does not show goes to the end.
 */
export function withPictures(text: string, pictures: Picture[]): string {
  let out = text;
  for (const { file, path } of pictures) {
    const local = resolve(file);
    const name = basename(local);
    const links = [file, local, name].flatMap((as) => [
      [`](${as})`, `](${path})`],
      [`](<${as}>)`, `](${path})`],
      [`](${encodeURI(as)})`, `](${path})`],
      [`href="${as}"`, `href="${path}"`],
    ]);
    const written = links.filter(([link]) => out.includes(link!));
    for (const [link, kept] of written) out = out.replaceAll(link!, kept!);
    if (!written.length) out = `${out.trimEnd()}${out.trim() ? "\n\n" : ""}![${name.replace(/[[\]\\]/g, "")}](${path})`;
  }
  return out;
}

interface SavedPicture {
  /** As the text has it. */
  path: string;
  /** Where it is on this computer, or why it is not. */
  file: string;
}

/** Saves the pictures that an issue and its comments show into a folder, for an agent to open. */
export async function savePictures(d: IssueDetail, folder: string): Promise<SavedPicture[]> {
  const s = session();
  const save = async (name: string): Promise<string> => {
    const file = join(folder, name);
    if (existsSync(file)) return file;
    // The text can be read without it.
    const res = await signedFetch(s, "GET", `/api/v1/issues/files/${name}`).catch(() => undefined);
    const bytes = res?.ok ? await res.arrayBuffer().catch(() => undefined) : undefined;
    if (!bytes) return res?.status === 404 ? "(it is gone)" : "(it could not be fetched; read the issue again for it)";
    writeFileSync(file, Buffer.from(bytes));
    return file;
  };
  const texts = [d.body, ...d.comment_list.map((c) => c.body)];
  const shown = texts.flatMap((t) => [...t.matchAll(/\/issues\/files\/([0-9a-f]{64}\.[a-z]{3,4})(?![\w.])/g)]);
  const names = [...new Set(shown.map((m) => m[1]!))];
  return Promise.all(
    names.slice(0, 20).map(async (name) => ({ path: `/issues/files/${name}`, file: await save(name) })),
  );
}
