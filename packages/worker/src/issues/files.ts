/** Pictures in issues and comments: kept among the pages' files (by content), and shown at /issues/files/<sha256>.<kind>. */
import { MAX_ISSUE_FILE_BYTES } from "@artifact/shared";
import { projectVisibleTo } from "../access/access.ts";
import { sha256Hex } from "../core/encoding.ts";
import { Refusal } from "../core/refusal.ts";
import { first, run, sql, statement } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { blobKey } from "../pages/blobs.ts";

/** What a picture may be: kinds that a browser draws and that hold no scripts (so no SVG). */
export const PICTURE_TYPES: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

/** How many bytes at the beginning of a file tell its kind. */
const HEAD = 16;

/** A picture says what it is, whatever its name says. */
function kindOf(head: Uint8Array): string | undefined {
  const at = (i: number, text: string) => [...text].every((c, k) => head[i + k] === c.charCodeAt(0));
  if (head[0] === 0x89 && at(1, "PNG\r\n")) return "png";
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "jpg";
  if (at(0, "GIF87a") || at(0, "GIF89a")) return "gif";
  return at(0, "RIFF") && at(8, "WEBP") ? "webp" : undefined;
}

/** The kind of a file that begins like this, if issues take it. */
function acceptedKind(head: Uint8Array, size: number): string {
  const kind = kindOf(head);
  if (!kind)
    throw new Refusal(
      400,
      "bad_picture",
      "A picture in an issue is a PNG, JPEG, WebP or GIF file. Publish anything else as a page and link it.",
    );
  if (size > MAX_ISSUE_FILE_BYTES)
    throw new Refusal(
      400,
      "too_large",
      `A picture in an issue is at most ${MAX_ISSUE_FILE_BYTES / 1048576}MB; this one is ${Math.ceil(size / 1048576)}MB.`,
    );
  return kind;
}

/** Lets the issues of a project show a file that an agent has uploaded, as it does those of a page. Returns its path. */
export async function addUploaded(
  work: Work,
  project: string,
  { sha256, name }: { sha256: string; name: string },
): Promise<string> {
  const { blobs } = work;
  const file = await blobs.head(blobKey(sha256));
  if (!file) throw new Refusal(400, "missing_blobs", "The picture was not uploaded.");
  const { size } = file;
  // R2 refuses to read a part of an empty file.
  const head = size ? await blobs.get(blobKey(sha256), { range: { offset: 0, length: HEAD } }) : null;
  const kind = acceptedKind(new Uint8Array(head ? await head.arrayBuffer() : []), size);
  return addToProject(work, project, { sha256, name, kind, size });
}

/** The same for one that somebody puts into a text in their browser. */
export async function addPicture(
  work: Work,
  project: string,
  name: string,
  bytes: Uint8Array<ArrayBuffer>,
): Promise<string> {
  const kind = acceptedKind(bytes.subarray(0, HEAD), bytes.length);
  const sha256 = await sha256Hex(bytes);
  if (!(await work.blobs.head(blobKey(sha256)))) await work.blobs.put(blobKey(sha256), bytes, { sha256 });
  return addToProject(work, project, { sha256, name, kind, size: bytes.length });
}

async function addToProject(
  { db, actor }: Work,
  project: string,
  { sha256, name, kind, size }: { sha256: string; name: string; kind: string; size: number },
): Promise<string> {
  await run(
    db,
    sql`insert or ignore into issue_files (sha256, project, type, size, name, uploaded_by, created_at)
      values (${sha256}, ${project}, ${PICTURE_TYPES[kind]!}, ${size}, ${name},
        ${actor.type === "user" ? actor.id : null}, ${new Date().toISOString()})`,
  );
  return `/issues/files/${sha256}.${kind}`;
}

/** How many pictures one person may put into issues through the browser in a day. */
const MAX_PICTURES_A_DAY = 200;

/** Refuses the next picture of somebody who has put in enough for a day. */
export async function checkDailyPictures(db: D1Database, userId: string): Promise<void> {
  const since = new Date(Date.now() - 864e5).toISOString();
  const today = await first<{ n: number }>(
    db,
    sql`select count(*) as n from issue_files where uploaded_by = ${userId} and created_at > ${since}`,
  );
  if (today!.n >= MAX_PICTURES_A_DAY)
    throw new Refusal(
      429,
      "too_many",
      `That is ${MAX_PICTURES_A_DAY} pictures in a day. Go on tomorrow, or publish them as a page.`,
    );
}

/** The file of a picture, for whoever may see a project whose issues show it. */
export async function findPicture({ db, blobs, actor }: Work, sha256: string): Promise<R2ObjectBody | null> {
  const shown = await first(
    db,
    sql`select 1 from issue_files f where f.sha256 = ${sha256} and ${projectVisibleTo(actor, sql`f.project`)}`,
  );
  return shown ? blobs.get(blobKey(sha256)) : null;
}

/** Forgets pictures that no issue uses, some time after they came; their files go with the next cleanup of unused ones. */
export const unusedFilesStatement = (db: D1Database, cutoff: string): D1PreparedStatement =>
  statement(
    db,
    sql`delete from issue_files where created_at <= ${cutoff}
      and not exists (select 1 from issue_file_uses u where u.sha256 = issue_files.sha256)`,
  );
