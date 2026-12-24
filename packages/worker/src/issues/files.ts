/** Pictures in issues and comments: kept among the pages' files (R2, by content), named by /issues/files/<sha256>.<ext>. */

import { ISSUE_FILE_TYPES, MAX_ISSUE_FILE_BYTES } from "@artifact/shared";
import { Refusal } from "../core/refusal.ts";
import type { TrackerRow } from "./store.ts";

/** How the files of these kinds begin; a picture says what it is, whatever its name says. */
function kindOf(head: Uint8Array): string | undefined {
  const at = (i: number, text: string) => [...text].every((c, k) => head[i + k] === c.charCodeAt(0));
  if (head[0] === 0x89 && at(1, "PNG\r\n")) return "png";
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "jpg";
  if (at(0, "GIF87a") || at(0, "GIF89a")) return "gif";
  return at(0, "RIFF") && at(8, "WEBP") ? "webp" : undefined;
}

export const issueFilePath = (sha256: string, ext: string): string => `/issues/files/${sha256}.${ext}`;

/** The kind of a picture that begins like this and is this long; or a problem that says why issues do not take it. */
export function pictureKind(head: Uint8Array, size: number): string {
  const ext = kindOf(head);
  if (!ext)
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
  return ext;
}

interface IssueFile {
  sha256: string;
  name: string;
  /** Who sent it through the browser. */
  userId?: string;
}

/** Lets the issues of a project show a file that was uploaded (blobs/<sha256>). Returns its path. */
export async function addIssueFile(
  env: { DB: D1Database; BLOBS: R2Bucket },
  tracker: TrackerRow,
  file: IssueFile,
): Promise<string> {
  const object = await env.BLOBS.get(`blobs/${file.sha256}`, { range: { offset: 0, length: 16 } });
  if (!object) throw new Refusal(400, "missing_blobs", "The picture was not uploaded.");
  const ext = pictureKind(new Uint8Array(await object.arrayBuffer()), object.size);
  await env.DB.prepare(
    "insert or ignore into issue_files (sha256, project, type, size, name, uploaded_by, created_at) values (?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(
      file.sha256,
      tracker.project,
      ISSUE_FILE_TYPES[ext]!,
      object.size,
      file.name,
      file.userId ?? null,
      new Date().toISOString(),
    )
    .run();
  return issueFilePath(file.sha256, ext);
}

/** How many pictures one person may put into issues through the browser in a day. */
const MAX_PICTURES_A_DAY = 200;

/** Lets a person upload another picture today, or says that it was enough. */
export async function mayUpload(db: D1Database, userId: string): Promise<void> {
  const n = await db
    .prepare("select count(*) as n from issue_files where uploaded_by = ? and created_at > ?")
    .bind(userId, new Date(Date.now() - 864e5).toISOString())
    .first<number>("n");
  if ((n ?? 0) >= MAX_PICTURES_A_DAY)
    throw new Refusal(
      429,
      "too_many",
      `That is ${MAX_PICTURES_A_DAY} pictures in a day. Go on tomorrow, or publish them as a page.`,
    );
}

/** The projects whose issues may show a picture. */
export async function projectsOfFile(db: D1Database, sha256: string): Promise<string[]> {
  const { results } = await db
    .prepare("select project from issue_files where sha256 = ?")
    .bind(sha256)
    .all<{ project: string }>();
  return results.map((r) => r.project);
}

/** A picture, for an <img>: opened by itself, it is a document that may do nothing. */
export function pictureResponse(object: R2ObjectBody, name: string): Response {
  return new Response(object.body, {
    headers: {
      "content-type": ISSUE_FILE_TYPES[name.slice(name.lastIndexOf(".") + 1)] ?? "application/octet-stream",
      "content-length": String(object.size),
      "cache-control": "private, max-age=31536000, immutable",
      "content-security-policy": "default-src 'none'; sandbox",
      "cross-origin-resource-policy": "same-origin",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
    },
  });
}

/** Forgets pictures that no issue uses, some time after they came; their files go with the next cleanup of unused ones. */
export function unusedFilesStatement(db: D1Database, cutoff: string): D1PreparedStatement {
  return db
    .prepare(
      "delete from issue_files where created_at <= ? and not exists (select 1 from issue_file_uses u where u.sha256 = issue_files.sha256)",
    )
    .bind(cutoff);
}
