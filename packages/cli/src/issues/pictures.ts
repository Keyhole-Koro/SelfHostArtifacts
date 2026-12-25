import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { type IssueDetail, MAX_ISSUE_FILE_BYTES } from "@artifact/shared";
import { sha256Hex } from "../bytes.ts";
import { type Session, session, signedFetch, signedJson, uploadMissing } from "../client.ts";
import { ArtifactError } from "../error.ts";

/** Keeps a picture for the issues of a project. Returns the address that shows it in their texts. */
export async function keepPicture(s: Session, project: string, name: string, bytes: Uint8Array): Promise<string> {
  const sha256 = sha256Hex(bytes);
  await uploadMissing(s, [{ sha256, bytes }]);
  return (await signedJson<{ path: string }>(s, "POST", "/api/v1/issues/files", { project, sha256, name })).path;
}

function readPicture(local: string): Uint8Array {
  let size: number;
  try {
    size = statSync(local).size;
  } catch {
    throw new ArtifactError(`The picture ${local} does not exist.`, "not_found");
  }
  if (size > MAX_ISSUE_FILE_BYTES)
    throw new ArtifactError(
      `A picture in an issue is at most ${MAX_ISSUE_FILE_BYTES / 1048576}MB; ${basename(local)} is ${Math.ceil(size / 1048576)}MB.`,
      "too_large",
    );
  return readFileSync(local);
}

/**
 * Uploads pictures and puts each where the text shows it: ![what it shows](shot.png), by its name or its path; one that
 * the text does not show goes to the end. Only files that are named here are sent, never one that a text happens to name.
 */
export async function withPictures(project: string, text: string, pictures: string[]): Promise<string> {
  const s = session();
  let out = text;
  for (const given of pictures) {
    const local = resolve(given);
    const name = basename(local);
    const path = await keepPicture(s, project, name, readPicture(local));
    const written = [given, local, name]
      .flatMap((as) => [`](${as})`, `](<${as}>)`, `](${encodeURI(as)})`])
      .filter((link) => out.includes(link));
    for (const link of written) out = out.replaceAll(link, `](${path})`);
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
