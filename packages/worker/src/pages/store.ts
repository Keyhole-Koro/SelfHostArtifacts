import type { Source, VersionFile } from "@artifact/shared";
import { takeOver } from "../access/restrictions.ts";
import { ensureSpace, projectNamed } from "../projects/spaces.ts";
import { setLabelsStatements } from "./labels.ts";
import { indexStatements, linkStatements } from "./search.ts";

export interface ArtifactRow {
  id: string;
  title: string;
  description: string | null;
  project: string | null;
  parent: string | null; // the page above it in the same project; see the tree functions below
  position: number;
  current_version: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  share_nonce: string | null; // public link; see share.ts
  share_expires_at: string | null;
  restriction: "edit" | "view" | null; // see access/access.ts
  set_id: string | null; // the set it was published in (pages/sets.ts), or null
  set_key: string | null; // its name in that set
}

export interface VersionRow {
  artifact_id: string;
  version: number;
  entry: string;
  files: Record<string, VersionFile>;
  allow_connect: string[];
  /** What the build said the version was made from, or null. */
  source: Source | null;
  created_by: string;
  created_at: string;
}

interface RawVersionRow extends Omit<VersionRow, "files" | "allow_connect" | "source"> {
  files: string;
  allow_connect: string | null;
  source?: string | null;
}

function parseVersion(row: RawVersionRow): VersionRow {
  return {
    ...row,
    files: JSON.parse(row.files) as Record<string, VersionFile>,
    allow_connect: row.allow_connect ? (JSON.parse(row.allow_connect) as string[]) : [],
    source: row.source ? (JSON.parse(row.source) as Source) : null,
  };
}

export async function getArtifact(
  db: D1Database,
  id: string,
  opts: { includeDeleted?: boolean } = {},
): Promise<ArtifactRow | undefined> {
  const row = await db.prepare("select * from artifacts where id = ?").bind(id).first<ArtifactRow>();
  if (!row || (row.deleted_at && !opts.includeDeleted)) return undefined;
  return row;
}

export async function getVersion(db: D1Database, id: string, version: number): Promise<VersionRow | undefined> {
  const row = await db
    .prepare("select * from versions where artifact_id = ? and version = ?")
    .bind(id, version)
    .first<RawVersionRow>();
  return row ? parseVersion(row) : undefined;
}

/** What a version was made from, said again by a build that made the same files from another commit. */
export async function setVersionSource(db: D1Database, id: string, version: number, source: string): Promise<void> {
  await db
    .prepare("update versions set source = ? where artifact_id = ? and version = ?")
    .bind(source, id, version)
    .run();
}

export async function listVersions(db: D1Database, id: string): Promise<VersionRow[]> {
  const { results } = await db
    .prepare("select * from versions where artifact_id = ? order by version desc")
    .bind(id)
    .all<RawVersionRow>();
  return results.map(parseVersion);
}

/** Who saved each version of a page: the device, and the person it belongs to. Newest first. */
export interface VersionAuthor {
  version: number;
  created_at: string;
  device_id: string | null;
  device_name: string | null;
  owner_name: string | null;
}

export async function versionAuthors(db: D1Database, id: string): Promise<VersionAuthor[]> {
  const { results } = await db
    .prepare(
      `select v.version, v.created_at, v.created_by as device_id, d.name as device_name, u.name as owner_name
       from versions v left join devices d on d.id = v.created_by left join users u on u.id = d.user_id
       where v.artifact_id = ? order by v.version desc`,
    )
    .bind(id)
    .all<VersionAuthor>();
  return results;
}

/** Devices that stand for a person editing in the browser (see browserDevice in pages/pages.tsx). */
export const BROWSER_DEVICE_PREFIX = "web-";

export interface NewVersion {
  title: string;
  description: string | undefined;
  /** On create, the project. On update, undefined keeps the page's project. */
  project?: string | undefined;
  /** On create, the page it goes under (already checked to be in `project`). */
  parent?: string | undefined;
  /** The page's text and the pages it links to, as the CLI read them; undefined from an older CLI. */
  text?: string | undefined;
  links?: string[] | undefined;
  /** The page's labels; undefined keeps them (on create: none). */
  labels?: string[] | undefined;
  entry: string;
  files: Record<string, VersionFile>;
  allowConnect: string[];
  deviceId: string;
  /** What the build says the version was made from (a set's source), as JSON; undefined: nothing said. */
  source?: string | undefined;
}

function versionInsert(db: D1Database, id: string, version: number, v: NewVersion, now: string): D1PreparedStatement {
  return db
    .prepare(
      "insert into versions (artifact_id, version, entry, files, allow_connect, text, source, created_by, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(
      id,
      version,
      v.entry,
      JSON.stringify(v.files),
      v.allowConnect.length ? JSON.stringify(v.allowConnect) : null,
      v.text ?? null,
      v.source ?? null,
      v.deviceId,
      now,
    );
}

export async function createArtifact(db: D1Database, id: string, v: NewVersion): Promise<void> {
  const now = new Date().toISOString();
  const parent = v.parent ?? null;
  await db.batch([
    ...(v.project ? [ensureSpace(db, v.project, now)] : []),
    db
      .prepare(
        `insert into artifacts (id, title, description, project, parent, position, current_version, created_at, updated_at)
         values (?, ?, ?, ?, ?, (select coalesce(max(position), 0) + 1 from artifacts where parent is ? and project is ? and deleted_at is null), 1, ?, ?)`,
      )
      .bind(id, v.title, v.description ?? null, v.project ?? null, parent, parent, v.project ?? null, now, now),
    versionInsert(db, id, 1, v, now),
    ...indexStatements(db, id, { title: v.title, description: v.description ?? null, text: v.text ?? "" }),
    ...linkStatements(db, id, v.links),
    ...(v.labels ? setLabelsStatements(db, id, v.labels) : []),
  ]);
}

/**
 * Adds version `expected + 1` and makes it current. Returns false when another publish got
 * there first: that version already exists, so the insert violates the primary key and the
 * batch (one transaction) rolls back.
 */
export async function addVersion(db: D1Database, id: string, expected: number, v: NewVersion): Promise<boolean> {
  const now = new Date().toISOString();
  const next = expected + 1;
  try {
    await db.batch([
      ...(v.project ? [ensureSpace(db, v.project, now)] : []),
      versionInsert(db, id, next, v, now),
      db
        .prepare(
          "update artifacts set current_version = ?, title = ?, description = ?, project = coalesce(?, project), updated_at = ? where id = ?",
        )
        .bind(next, v.title, v.description ?? null, v.project ?? null, now, id),
      ...indexStatements(db, id, { title: v.title, description: v.description ?? null, text: v.text }),
      ...linkStatements(db, id, v.links),
      ...(v.labels ? setLabelsStatements(db, id, v.labels) : []),
    ]);
    return true;
  } catch (e) {
    if (String(e).includes("UNIQUE constraint failed")) return false;
    throw e;
  }
}

/**
 * Moving to the trash also turns the public link off, so restoring does not reopen it. The pages
 * under it move up to its parent, with its restriction, so the tree never points into the trash.
 */
export async function trashArtifact(db: D1Database, id: string): Promise<boolean> {
  const done = await db.batch([
    ...takeOver(db, "select id, ?1 from artifacts where parent = ?1 and deleted_at is null", id),
    db
      .prepare(
        "update artifacts set parent = (select parent from artifacts where id = ?) where parent = ? and deleted_at is null",
      )
      .bind(id, id),
    db
      .prepare(
        "update artifacts set deleted_at = ?, share_nonce = null, share_expires_at = null where id = ? and deleted_at is null",
      )
      .bind(new Date().toISOString(), id),
  ]);
  return done.at(-1)!.meta.changes === 1;
}

/**
 * Takes a page out of the trash. It comes back under `parent` if the caller names one, in that page's
 * project; else into the project its own one's name means by now (another spelling may have come into use
 * meanwhile, and be limited to members), under the nearest page above it that is still there, else at the
 * top. Restrictions that held for it there go on doing so: it takes over those of the pages that are no
 * longer above it.
 */
export async function restoreArtifact(db: D1Database, id: string, parent?: string): Promise<void> {
  const home = await db
    .prepare("select project from artifacts where id = ?")
    .bind(parent ?? id)
    .first<{ project: string | null }>();
  const project = await projectNamed(db, home?.project ?? null);
  // above: the pages above it when it was deleted, some in the trash since. there: those above its new place.
  const tree = `with recursive above(id, depth) as (
      select parent, 1 from artifacts where id = ?1
      union all select a.parent, u.depth + 1 from above u join artifacts a on a.id = u.id where a.parent is not null and u.depth < 100
    ), place(id) as (
      select coalesce(?2, (select a.id from above u join artifacts a on a.id = u.id
        where a.deleted_at is null and a.project is ?3 order by u.depth limit 1))
    ), there(id) as (
      select id from place union select a.parent from there t join artifacts a on a.id = t.id
    )`;
  await db.batch([
    ...takeOver(
      db,
      `${tree} select ?1, id from above where id not in (select id from there where id is not null)`,
      id,
      parent ?? null,
      project,
    ),
    db
      .prepare(
        `${tree} update artifacts set deleted_at = null, project = ?3, parent = (select id from place) where id = ?1`,
      )
      .bind(id, parent ?? null, project),
  ]);
}

/** Removes outbound access from every version, until the next publish asks for it again. */
export async function revokeConnect(db: D1Database, id: string): Promise<void> {
  await db.prepare("update versions set allow_connect = null where artifact_id = ?").bind(id).run();
}

/** Opens (or extends) the public link with `nonce` until `expiresAt`. */
export async function setShare(db: D1Database, id: string, nonce: string, expiresAt: string): Promise<void> {
  await db
    .prepare("update artifacts set share_nonce = ?, share_expires_at = ? where id = ? and deleted_at is null")
    .bind(nonce, expiresAt, id)
    .run();
}

export async function clearShare(db: D1Database, id: string): Promise<void> {
  await db.prepare("update artifacts set share_nonce = null, share_expires_at = null where id = ?").bind(id).run();
}

/** A version's text as the CLI read it, or null when none was recorded. */
export async function versionText(db: D1Database, id: string, version: number): Promise<string | null | undefined> {
  const row = await db
    .prepare("select text from versions where artifact_id = ? and version = ?")
    .bind(id, version)
    .first<{ text: string | null }>();
  return row ? row.text : undefined;
}
