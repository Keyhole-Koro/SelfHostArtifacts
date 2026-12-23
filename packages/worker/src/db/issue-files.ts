/** Pictures in issues and comments: kept among the pages' files (R2, by content), named by /issues/files/<sha256>.<ext>. */
import { ISSUE_FILE_TYPES, MAX_ISSUE_FILE_BYTES, issueFileSchema } from "@artifact/shared";
import type { z } from "zod";
import { IssueProblem, trackerOf } from "./issues.ts";

/** How the files of these kinds begin; a picture says what it is, whatever its name says. */
function kindOf(head: Uint8Array): string | undefined {
  const at = (i: number, text: string) => [...text].every((c, k) => head[i + k] === c.charCodeAt(0));
  if (head[0] === 0x89 && at(1, "PNG\r\n")) return "png";
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "jpg";
  if (at(0, "GIF87a") || at(0, "GIF89a")) return "gif";
  return at(0, "RIFF") && at(8, "WEBP") ? "webp" : undefined;
}

export const issueFilePath = (sha256: string, ext: string): string => `/issues/files/${sha256}.${ext}`;

/** Lets issues of a project show a file that was uploaded (blobs/<sha256>). Returns its path. */
export async function addIssueFile(env: { DB: D1Database; BLOBS: R2Bucket }, file: z.infer<typeof issueFileSchema>): Promise<string> {
  const tracker = await trackerOf(env.DB, file.project);
  if (!tracker) throw new IssueProblem(404, "no_tracker", `The project ${file.project} keeps no issues.`);
  const object = await env.BLOBS.get(`blobs/${file.sha256}`, { range: { offset: 0, length: 16 } });
  if (!object) throw new IssueProblem(400, "missing_blobs", "The picture was not uploaded.");
  const ext = kindOf(new Uint8Array(await object.arrayBuffer()));
  if (!ext) throw new IssueProblem(400, "bad_picture", "A picture in an issue is a PNG, JPEG, WebP or GIF file. Publish anything else as a page and link it.");
  if (object.size > MAX_ISSUE_FILE_BYTES) throw new IssueProblem(400, "too_large", `A picture in an issue is at most ${MAX_ISSUE_FILE_BYTES / 1048576}MB; this one is ${Math.ceil(object.size / 1048576)}MB.`);
  await env.DB
    .prepare("insert or ignore into issue_files (sha256, project, type, size, name, created_at) values (?, ?, ?, ?, ?, ?)")
    .bind(file.sha256, tracker.project, ISSUE_FILE_TYPES[ext]!, object.size, file.name, new Date().toISOString())
    .run();
  return issueFilePath(file.sha256, ext);
}

/** The projects whose issues may show a picture. */
export async function projectsOfFile(db: D1Database, sha256: string): Promise<string[]> {
  const { results } = await db.prepare("select project from issue_files where sha256 = ?").bind(sha256).all<{ project: string }>();
  return results.map((r) => r.project);
}

export function pictureResponse(object: R2ObjectBody, name: string): Response {
  return new Response(object.body, {
    headers: {
      "content-type": ISSUE_FILE_TYPES[name.slice(name.lastIndexOf(".") + 1)] ?? "application/octet-stream",
      "content-length": String(object.size),
      "cache-control": "private, max-age=31536000, immutable",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}

/** Forgets pictures that no issue shows any more; their files go with the next cleanup of unused ones. */
export function unusedFilesStatement(db: D1Database, cutoff: string): D1PreparedStatement {
  return db
    .prepare(
      `delete from issue_files where created_at <= ?
       and not exists (select 1 from issues i where instr(i.body, issue_files.sha256))
       and not exists (select 1 from issue_comments c where instr(c.body, issue_files.sha256))`,
    )
    .bind(cutoff);
}
