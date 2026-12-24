import type { Source, VersionFile } from "@artifact/shared";
import { takeOver } from "../access/restrictions.ts";
import { all, first, run, Sql, sql, statement } from "../core/sql.ts";
import { ensureSpace, projectNamed } from "../projects/spaces.ts";
import { setLabelsStatements } from "./labels.ts";
import { indexStatements, linkStatements } from "./search.ts";

export interface ArtifactRow {
  id: string;
  title: string;
  description: string | null;
  project: string | null;
  parent: string | null; // the page above it in the same project; see tree.ts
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
  source: string | null;
}

/** All that a version has but its text, which may be long and is wanted seldom: versionText(). */
const VERSION = sql`artifact_id, version, entry, files, allow_connect, source, created_by, created_at`;

const parsed = (row: RawVersionRow): VersionRow => ({
  ...row,
  files: JSON.parse(row.files),
  allow_connect: row.allow_connect ? JSON.parse(row.allow_connect) : [],
  source: row.source ? JSON.parse(row.source) : null,
});

/** The page with this id, unless it is in the trash. */
export const getArtifact = (db: D1Database, id: string): Promise<ArtifactRow | undefined> =>
  first(db, sql`select * from artifacts where id = ${id} and deleted_at is null`);

export async function getVersion(db: D1Database, id: string, version: number): Promise<VersionRow | undefined> {
  const row = await first<RawVersionRow>(
    db,
    sql`select ${VERSION} from versions where artifact_id = ${id} and version = ${version}`,
  );
  return row && parsed(row);
}

/** What a version was made from, said again by a build that made the same files from another commit. */
export async function setVersionSource(db: D1Database, id: string, version: number, source: string): Promise<void> {
  await run(db, sql`update versions set source = ${source} where artifact_id = ${id} and version = ${version}`);
}

export async function listVersions(db: D1Database, id: string): Promise<VersionRow[]> {
  const rows = await all<RawVersionRow>(
    db,
    sql`select ${VERSION} from versions where artifact_id = ${id} order by version desc`,
  );
  return rows.map(parsed);
}

/** A version's text as the CLI read it, or null when none was recorded. */
export async function versionText(db: D1Database, id: string, version: number): Promise<string | null | undefined> {
  const row = await first<{ text: string | null }>(
    db,
    sql`select text from versions where artifact_id = ${id} and version = ${version}`,
  );
  return row?.text;
}

/** Who saved each version of a page: the device, and the person it belongs to. Newest first. */
export interface VersionAuthor {
  version: number;
  created_at: string;
  device_id: string | null;
  device_name: string | null;
  owner_name: string | null;
}

export const versionAuthors = (db: D1Database, id: string): Promise<VersionAuthor[]> =>
  all(
    db,
    sql`select v.version, v.created_at, v.created_by as device_id, d.name as device_name, u.name as owner_name
      from versions v left join devices d on d.id = v.created_by left join users u on u.id = d.user_id
      where v.artifact_id = ${id} order by v.version desc`,
  );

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

/** A statement of a batch. What the neighbours add to one comes as D1's own (labels.ts, search.ts, spaces.ts, takeOver). */
export type Statement = Sql | D1PreparedStatement;

/** Runs them in one transaction, all or none. */
export const together = (db: D1Database, statements: readonly Statement[]): Promise<D1Result[]> =>
  db.batch(statements.map((it) => (it instanceof Sql ? statement(db, it) : it)));

/** takeOver() for the pairs that a query written with sql`…` selects. Its values are ids and names of projects. */
export const takingOver = (db: D1Database, gone: Sql): D1PreparedStatement[] =>
  takeOver(db, gone.text, ...gone.values.map((value) => value as string | null));

const versionInsert = (id: string, version: number, v: NewVersion, now: string): Sql =>
  sql`insert into versions (artifact_id, version, entry, files, allow_connect, text, source, created_by, created_at)
    values (${id}, ${version}, ${v.entry}, ${JSON.stringify(v.files)},
      ${v.allowConnect.length ? JSON.stringify(v.allowConnect) : null}, ${v.text ?? null}, ${v.source ?? null},
      ${v.deviceId}, ${now})`;

export async function createArtifact(db: D1Database, id: string, v: NewVersion): Promise<void> {
  const now = new Date().toISOString();
  const [project, parent, description] = [v.project ?? null, v.parent ?? null, v.description ?? null];
  await together(db, [
    ...(project ? [ensureSpace(db, project, now)] : []),
    sql`insert into artifacts (id, title, description, project, parent, position, current_version, created_at, updated_at)
      values (${id}, ${v.title}, ${description}, ${project}, ${parent},
        (select coalesce(max(position), 0) + 1 from artifacts
          where parent is ${parent} and project is ${project} and deleted_at is null), 1, ${now}, ${now})`,
    versionInsert(id, 1, v, now),
    ...indexStatements(db, id, { title: v.title, description, text: v.text ?? "" }),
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
  const description = v.description ?? null;
  try {
    await together(db, [
      ...(v.project ? [ensureSpace(db, v.project, now)] : []),
      versionInsert(id, next, v, now),
      sql`update artifacts set current_version = ${next}, title = ${v.title}, description = ${description},
        project = coalesce(${v.project ?? null}, project), updated_at = ${now} where id = ${id}`,
      ...indexStatements(db, id, { title: v.title, description, text: v.text }),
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
  const done = await together(db, [
    ...takingOver(db, sql`select id, ${id} from artifacts where parent = ${id} and deleted_at is null`),
    sql`update artifacts set parent = (select parent from artifacts where id = ${id})
      where parent = ${id} and deleted_at is null`,
    sql`update artifacts set deleted_at = ${new Date().toISOString()}, share_nonce = null, share_expires_at = null
      where id = ${id} and deleted_at is null`,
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
  const home = await first<{ project: string | null }>(
    db,
    sql`select project from artifacts where id = ${parent ?? id}`,
  );
  const project = await projectNamed(db, home?.project ?? null);
  // above: the pages above it when it was deleted, some in the trash since. there: those above its new place.
  const tree = sql`with recursive above(id, depth) as (
      select parent, 1 from artifacts where id = ${id}
      union all select a.parent, u.depth + 1 from above u join artifacts a on a.id = u.id where a.parent is not null and u.depth < 100
    ), place(id) as (
      select coalesce(${parent ?? null}, (select a.id from above u join artifacts a on a.id = u.id
        where a.deleted_at is null and a.project is ${project} order by u.depth limit 1))
    ), there(id) as (
      select id from place union select a.parent from there t join artifacts a on a.id = t.id
    )`;
  await together(db, [
    ...takingOver(
      db,
      sql`${tree} select ${id}, id from above where id not in (select id from there where id is not null)`,
    ),
    sql`${tree} update artifacts set deleted_at = null, project = ${project}, parent = (select id from place)
      where id = ${id}`,
  ]);
}

/** Removes outbound access from every version, until the next publish asks for it again. */
export async function revokeConnect(db: D1Database, id: string): Promise<void> {
  await run(db, sql`update versions set allow_connect = null where artifact_id = ${id}`);
}

/** Opens (or extends) the public link with `nonce` until `expiresAt`. */
export async function setShare(db: D1Database, id: string, nonce: string, expiresAt: string): Promise<void> {
  await run(
    db,
    sql`update artifacts set share_nonce = ${nonce}, share_expires_at = ${expiresAt}
      where id = ${id} and deleted_at is null`,
  );
}

export async function clearShare(db: D1Database, id: string): Promise<void> {
  await run(db, sql`update artifacts set share_nonce = null, share_expires_at = null where id = ${id}`);
}
