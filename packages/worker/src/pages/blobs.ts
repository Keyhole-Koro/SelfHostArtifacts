import type { VersionFile } from "@artifact/shared";
import { daysBefore } from "../core/days.ts";
import { sha256Hex, utf8 } from "../core/encoding.ts";
import { all, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";

/** A file is kept once, under the hash of its bytes, however many versions have it. */
export const blobKey = (sha256: string) => `blobs/${sha256}`;

/** Keeps a text as a file. */
export async function storeText(blobs: R2Bucket, text: string, type: string): Promise<VersionFile> {
  const bytes = utf8(text);
  const sha256 = await sha256Hex(bytes);
  if (!(await blobs.head(blobKey(sha256)))) await blobs.put(blobKey(sha256), bytes, { sha256 });
  return { sha256, size: bytes.length, type };
}

/** The text of a file, or undefined where the bucket has lost its bytes. */
export async function readText(blobs: R2Bucket, file: VersionFile): Promise<string | undefined> {
  return (await blobs.get(blobKey(file.sha256)))?.text();
}

/** A file that is younger than this stays although nothing uses it: what is to use it may still be on its way. */
const DAYS_OF_GRACE = 1;

/** Deletes the files that no version of a page and no issue uses. Says how many. */
export async function deleteUnusedFiles({ db, blobs }: Pick<Work, "db" | "blobs">, now: Date): Promise<number> {
  const used = await all<{ sha256: string }>(
    db,
    sql`select json_extract(file.value, '$.sha256') as sha256 from versions v, json_each(v.files) file
      union select sha256 from issue_files`,
  );
  const inUse = new Set(used.map(({ sha256 }) => blobKey(sha256)));
  const since = daysBefore(now, DAYS_OF_GRACE);
  let deleted = 0;
  let cursor: string | undefined;
  do {
    const page = await blobs.list({ prefix: blobKey(""), cursor, limit: 1000 });
    const unused = page.objects.filter(({ key, uploaded }) => !inUse.has(key) && uploaded.toISOString() < since);
    if (unused.length) await blobs.delete(unused.map(({ key }) => key));
    deleted += unused.length;
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return deleted;
}
