/**
 * The files of pages and issues. The bucket keeps each once, under the hash of its bytes, however many versions have it.
 * Which ones it keeps is in the table `blobs`: the database tells of all files of a build in one answer, the bucket only
 * of one at a time, and a request may not ask without end.
 */
import type { VersionFile } from "@rolltop/shared";
import { daysBefore } from "../core/days.ts";
import { sha256Hex, utf8 } from "../core/encoding.ts";
import { all, among, run, type Sql, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";

export const blobKey = (sha256: string) => `blobs/${sha256}`;

/** Those of these files that are kept, with their sizes. */
export async function blobsKept(db: D1Database, hashes: string[]): Promise<Map<string, number>> {
  const rows = await all<{ sha256: string; size: number }>(
    db,
    sql`select sha256, size from blobs where sha256 in ${among(hashes)}`,
  );
  return new Map(rows.map(({ sha256, size }) => [sha256, size]));
}

/** Notes that the bucket has a file from now on. */
export async function noteBlob(db: D1Database, sha256: string, size: number): Promise<void> {
  const now = new Date().toISOString();
  await run(db, sql`insert or replace into blobs (sha256, size, kept_at) values (${sha256}, ${size}, ${now})`);
}

/** Keeps bytes, unless they are kept already. Gives their hash. */
export async function keepBytes({ db, blobs }: Work, bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const sha256 = await sha256Hex(bytes);
  if ((await blobsKept(db, [sha256])).size === 0) {
    await blobs.put(blobKey(sha256), bytes, { sha256 });
    await noteBlob(db, sha256, bytes.length);
  }
  return sha256;
}

/** Keeps a text as a file. */
export async function storeText(work: Work, text: string, type: string): Promise<VersionFile> {
  const bytes = utf8(text);
  return { sha256: await keepBytes(work, bytes), size: bytes.length, type };
}

/** The text of a file, or undefined where the bucket has lost its bytes. */
export async function readText(blobs: R2Bucket, file: VersionFile): Promise<string | undefined> {
  return (await blobs.get(blobKey(file.sha256)))?.text();
}

/**
 * The same for whoever changes it and writes it back. It is undefined too if it is not in UTF-8, for that would destroy it.
 * A mark at its beginning that says so is a part of it.
 */
export async function readToChange(blobs: R2Bucket, file: VersionFile): Promise<string | undefined> {
  const bytes = await (await blobs.get(blobKey(file.sha256)))?.arrayBuffer();
  try {
    return bytes && new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

/** A file that is younger than this stays although nothing uses it: what is to use it may still be on its way. */
const DAYS_OF_GRACE = 1;

/** The files that a version of a page or an issue has. It reads the list of every version. */
const USED = sql`(select f.value ->> 'sha256' from versions v, json_each(v.files) f union select sha256 from issue_files)`;

/**
 * None of these files has gone with the cleanup since they were looked up. Whatever begins to use one asks this as it is
 * stored (batchIf). The lists of the versions are only read for a file that the table does not know.
 */
export const stillKept = (hashes: string[]): Sql =>
  sql`not exists (select 1 from json_each(${JSON.stringify([...new Set(hashes)])})
    where value not in (select sha256 from blobs) and value not in ${USED})`;

/**
 * Deletes the files that no version of a page and no issue uses. Says how many. The table also forgets those that the
 * bucket has lost: whoever publishes one again is asked to send it, and the pages that have it are whole again.
 */
export async function deleteUnusedFiles({ db, blobs }: Pick<Work, "db" | "blobs">, now: Date): Promise<number> {
  const since = daysBefore(now, DAYS_OF_GRACE);
  // The table forgets them first: whoever wants to use one from now on is asked to send it again.
  await run(db, sql`delete from blobs where kept_at < ${since} and sha256 not in ${USED}`);
  let deleted = 0;
  let cursor: string | undefined;
  let after = "";
  do {
    const page = await blobs.list({ prefix: blobKey(""), cursor, limit: 1000 });
    // The bucket lists them in order: what the table has up to the last of these, and they do not, is lost.
    const there = page.objects.map(({ key }) => key.slice(blobKey("").length));
    const last = page.truncated ? (there.at(-1) ?? after) : "f".repeat(64);
    await run(
      db,
      sql`delete from blobs
        where sha256 > ${after} and sha256 <= ${last} and kept_at < ${since} and sha256 not in ${among(there)}`,
    );
    after = last;
    const old = page.objects.filter(({ uploaded }) => uploaded.toISOString() < since);
    // Hardly any is unknown to the table. Only then the versions are asked too, one of which has it if the site was
    // updated while somebody published.
    const unused = await all<{ key: string }>(
      db,
      sql`select value as key from json_each(${JSON.stringify(old.map(({ key }) => key))})
        where substr(value, ${blobKey("").length + 1}) not in (select sha256 from blobs)
          and substr(value, ${blobKey("").length + 1}) not in ${USED}`,
    );
    if (unused.length) await blobs.delete(unused.map(({ key }) => key));
    deleted += unused.length;
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return deleted;
}
