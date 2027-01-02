import type { Manifest, Source, VersionFile } from "@codesk/shared";
import { type Restriction, takeOver } from "../access/restrictions.ts";
import { all, allOf, among, batch, batchIf, first, run, type Sql, sql } from "../core/sql.ts";
import type { Actor, Reader } from "../core/work.ts";
import { projectNamed } from "../projects/projects.ts";
import { ensureProject } from "../projects/store.ts";
import { stillKept } from "./blobs.ts";
import { setLabels } from "./labels.ts";
import { indexText, setLinks } from "./search.ts";
import { purged } from "./trash.ts";

export interface PageRecord {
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

/** As the database has it. */
export interface RawVersionRow extends Omit<VersionRow, "files" | "allow_connect" | "source"> {
  files: string;
  allow_connect: string | null;
  source: string | null;
}

/** All that a version has but its text, which may be long and is wanted seldom. */
const VERSION = sql`artifact_id, version, entry, files, allow_connect, source, created_by, created_at`;

export const parsed = (row: RawVersionRow): VersionRow => ({
  ...row,
  files: JSON.parse(row.files),
  allow_connect: row.allow_connect ? JSON.parse(row.allow_connect) : [],
  source: row.source ? JSON.parse(row.source) : null,
});

/** The page with this id, unless it is in the trash. */
export const getPage = (db: D1Database, id: string): Promise<PageRecord | undefined> =>
  first(db, sql`select * from artifacts where id = ${id} and deleted_at is null`);

/** One version of a page; without a number the current one. */
export const versionQuery = (id: string, version?: number): Sql<RawVersionRow> =>
  sql`select ${VERSION} from versions where artifact_id = ${id}
    and version = coalesce(${version ?? null}, (select current_version from artifacts where id = ${id}))`;

export async function getVersion(db: D1Database, id: string, version: number): Promise<VersionRow | undefined> {
  const row = await first(db, versionQuery(id, version));
  return row && parsed(row);
}

/** What a version was made from, said again by a build that made the same files from another commit. */
export const setVersionSource = (id: string, version: number, source: Source): Sql =>
  sql`update versions set source = ${JSON.stringify(source)} where artifact_id = ${id} and version = ${version}`;

/** A page with its current version, and all else that publishing it can change. */
export interface WholePage {
  page: PageRecord;
  version: VersionRow;
  text: string | null;
  labels: string[];
  links: string[];
}

/** The page `a` of which `which` is true, also when it is in the trash. */
export async function wholePage(db: D1Database, which: Sql): Promise<WholePage | undefined> {
  const its = (id: Sql): Sql => sql`${id} = (select a.id from artifacts a where ${which})`;
  const [pages, versions, labels, links] = await allOf(db, [
    sql<PageRecord>`select a.* from artifacts a where ${which}`,
    sql<RawVersionRow & { text: string | null }>`select ${VERSION}, text from versions where ${its(sql`artifact_id`)}
      and version = (select current_version from artifacts where id = artifact_id)`,
    sql<{ label: string }>`select label from labels where ${its(sql`artifact_id`)}`,
    sql<{ to_id: string }>`select to_id from links where ${its(sql`from_id`)}`,
  ]);
  const [[page], [version]] = [pages, versions];
  if (!page || !version) return undefined;
  const { text, ...row } = version;
  return {
    page,
    version: parsed(row),
    text,
    labels: labels.map(({ label }) => label),
    links: links.map(({ to_id }) => to_id),
  };
}

export async function listVersions(db: D1Database, id: string): Promise<VersionRow[]> {
  const rows = await all<RawVersionRow>(
    db,
    sql`select ${VERSION} from versions where artifact_id = ${id} order by version desc`,
  );
  return rows.map(parsed);
}

/** Who saved a version: the device, and the person it belongs to. */
export interface VersionAuthor {
  version: number;
  created_at: string;
  device_id: string | null;
  device_name: string | null;
  owner_name: string | null;
  owner_id: string | null;
}

/** Who saved each version of a page, or each of `those` versions `v`. The newest comes first. */
export const versionAuthorsQuery = (id: string, those: Sql = sql`true`): Sql<VersionAuthor> =>
  sql`select v.version, v.created_at, v.created_by as device_id, d.name as device_name, u.name as owner_name,
      u.id as owner_id
    from versions v left join devices d on d.id = v.created_by left join users u on u.id = d.user_id
    where v.artifact_id = ${id} and ${those} order by v.version desc`;

/** Who makes versions: an agent's computer, or a person in the browser. */
export type Maker = Extract<Actor, { id: string }>;

// A version is recorded under a device. What a person saves in the browser has one too, one for each of them. It is
// revoked from the start, so that it can never sign a request.

const BROWSER = "web-";
export const isBrowser = (deviceId: string): boolean => deviceId.startsWith(BROWSER);

/** Whether a person has saved this version in the browser, and no agent. */
export const madeInBrowserBy = ({ created_by }: Pick<VersionRow, "created_by">, user: string): boolean =>
  created_by === BROWSER + user;

/** The name of the person whom such a device stands for. Those of other devices stay as they are. */
export const nameOfPerson = (deviceName: string): string => deviceName.replace(/ \(browser\)$/, "");

const browserDevice = ({ id, name }: Maker, now: string): Sql =>
  sql`insert or ignore into devices (id, name, public_key, created_at, revoked_at, user_id)
    values (${BROWSER + id}, ${`${name} (browser)`}, '', ${now}, ${now}, ${id})`;

/** The same for a workflow on GitHub that may write pages (issues/run-pages.ts), by the rule that allows it. */
const RUNS = "run-";
export const madeByRun = ({ created_by }: Pick<VersionRow, "created_by">): boolean => created_by.startsWith(RUNS);
export function runsDevice(rule: string, name: string): { id: string; name: string; known: Sql } {
  const [id, now] = [RUNS + rule, new Date().toISOString()];
  const known = sql`insert or ignore into devices (id, name, public_key, created_at, revoked_at)
    values (${id}, ${name}, '', ${now}, ${now})`;
  return { id, name, known };
}

/** Who saved a version: the person, or the agent's computer. */
export async function savedBy(db: D1Database, id: string, version: number): Promise<string> {
  const device = await first<{ name: string }>(
    db,
    sql`select d.name from versions v join devices d on d.id = v.created_by
      where v.artifact_id = ${id} and v.version = ${version}`,
  );
  return nameOfPerson(device?.name ?? "someone");
}

/**
 * Whose version stands against what `actor` has written: the name of who saved it, and that it is `yours` when they
 * have saved it themselves, in another tab or on another device. Nobody is set against their own name.
 */
export async function savedByWhom(
  { db, actor }: Reader,
  version: Pick<VersionRow, "artifact_id" | "version" | "created_by">,
) {
  const by = await savedBy(db, version.artifact_id, version.version);
  return { by, ...(actor.type === "user" && madeInBrowserBy(version, actor.id) && { yours: true }) };
}

/** A version to be stored: what a manifest says of it, and its files as they are in the bucket. */
export interface NewVersion
  extends Pick<Manifest, "title" | "description" | "entry" | "allow_connect" | "text" | "links" | "labels"> {
  files: Record<string, VersionFile>;
  /** What the build says that it was made from. */
  source?: Source;
}

/** What is written with each version: itself, and what the search, the links and the labels have of its page. */
function writeVersion(
  id: string,
  number: number,
  { title, description, entry, files, allow_connect = [], text, links, labels, source }: NewVersion,
  by: Maker,
  now: string,
): Sql[] {
  return [
    ...(by.type === "user" ? [browserDevice(by, now)] : []),
    sql`insert into versions (artifact_id, version, entry, files, allow_connect, text, source, created_by, created_at)
      values (${id}, ${number}, ${entry}, ${JSON.stringify(files)},
        ${allow_connect.length ? JSON.stringify(allow_connect) : null}, ${text ?? null},
        ${source ? JSON.stringify(source) : null}, ${by.type === "user" ? BROWSER + by.id : by.id}, ${now})`,
    ...indexText(id, { title, description: description ?? null, text }),
    ...setLinks(id, links),
    ...(labels ? setLabels(id, labels) : []),
  ];
}

const filesKept = ({ files }: NewVersion): Sql => stillKept(Object.values(files).map(({ sha256 }) => sha256));

/**
 * Makes a page with its first version, the last of the pages under `parent`, and runs `statements` with it. False when
 * `holds` is not true, or one of its files has just gone.
 */
export async function insertPage(
  db: D1Database,
  id: string,
  version: NewVersion,
  by: Maker,
  {
    project,
    parent,
    set,
    restriction,
  }: {
    project: string | null;
    parent: string | null;
    set?: { id: string; key: string };
    restriction?: Restriction | undefined;
  },
  { holds, statements = [] }: { holds: Sql; statements?: Sql[] },
): Promise<boolean> {
  const now = new Date().toISOString();
  const done = await batchIf(db, sql`${holds} and ${filesKept(version)}`, [
    ...(project ? [ensureProject(project, now)] : []),
    sql`insert into artifacts (id, title, description, project, parent, position, current_version, created_at, updated_at,
        set_id, set_key, restriction)
      values (${id}, ${version.title}, ${version.description ?? null}, ${project}, ${parent},
        (select coalesce(max(position), 0) + 1 from artifacts
          where parent is ${parent} and project is ${project} and deleted_at is null), 1, ${now}, ${now},
        ${set?.id ?? null}, ${set?.key ?? null}, ${restriction ?? null})`,
    ...writeVersion(id, 1, version, by, now),
    ...statements,
  ]);
  return done !== undefined;
}

/** The page is not in the trash, and this is still its current version. */
const stillAt = (id: string, version: number): Sql =>
  sql`exists (select 1 from artifacts where id = ${id} and deleted_at is null and current_version = ${version})`;

/**
 * Makes `next` the current version of a page, and runs `statements` with it. False when another one got there first, the
 * page went to the trash, one of the files has just gone, or `holds` is not true.
 */
export async function addVersion(
  db: D1Database,
  id: string,
  next: number,
  version: NewVersion,
  by: Maker,
  { holds, statements }: { holds: Sql; statements: Sql[] },
): Promise<boolean> {
  const now = new Date().toISOString();
  const done = await batchIf(db, sql`${stillAt(id, next - 1)} and ${holds} and ${filesKept(version)}`, [
    ...writeVersion(id, next, version, by, now),
    sql`update artifacts set current_version = ${next}, title = ${version.title},
      description = ${version.description ?? null}, updated_at = ${now} where id = ${id}`,
    ...statements,
  ]);
  return done !== undefined;
}

/** Records the text and the links of a page's current version anew, for the search too. False when it has another one by now. */
export async function replaceText(
  db: D1Database,
  { id, title, description, current_version }: PageRecord,
  { text, links }: { text: string; links: string[] },
): Promise<boolean> {
  const done = await batchIf(db, stillAt(id, current_version), [
    sql`update versions set text = ${text} where artifact_id = ${id} and version = ${current_version}`,
    ...indexText(id, { title, description, text }),
    ...setLinks(id, links),
    // The vectors go by the version, which stays the same: without this the page would seem to have them already.
    sql`update page_vectors set version = 0 where artifact_id = ${id}`,
  ]);
  return done !== undefined;
}

/** What a page left behind when it went to the trash: the pages that stood `under` it, and where they moved up to. */
export interface Lifted {
  above: string | null;
  under: string[];
}

/**
 * Moving to the trash also turns the public link off, so restoring does not reopen it. The pages
 * under it move up to its parent, with its restriction, so the tree never points into the trash.
 * Gives which those were, for whoever brings it back, and undefined when it was not there to move, or has another
 * version by now than the `only` one that it was to go with.
 */
export async function moveToTrash(db: D1Database, id: string, only?: number): Promise<Lifted | undefined> {
  const [[page], under] = await allOf<[{ parent: string | null }, { id: string }]>(db, [
    sql`select parent from artifacts where id = ${id} and deleted_at is null`,
    sql`select id from artifacts where parent = ${id} and deleted_at is null`,
  ]);
  const isThere = sql`exists (select 1 from artifacts where id = ${id} and deleted_at is null
    and ${only ? sql`current_version = ${only}` : sql`true`})`;
  const done = await batchIf(db, isThere, [
    ...takeOver(sql`select id, ${id} from artifacts where parent = ${id} and deleted_at is null`),
    sql`update artifacts set parent = (select parent from artifacts where id = ${id})
      where parent = ${id} and deleted_at is null`,
    sql`update artifacts set deleted_at = ${new Date().toISOString()}, share_nonce = null, share_expires_at = null
      where id = ${id} and deleted_at is null`,
  ]);
  return page && done?.at(-1) === 1 ? { above: page.parent, under: under.map((one) => one.id) } : undefined;
}

/**
 * Takes a page out of the trash. It comes back under `parent` if the caller names one, in that page's
 * project; else into the project its own one's name means by now (another spelling may have come into use
 * meanwhile, and be limited to members), under the nearest page above it that is still there, else at the
 * top. Restrictions that held for it there go on doing so: it takes over those of the pages that are no
 * longer above it.
 *
 * With `lifted`, the pages that moved up when it went to the trash stand under it again: those that are still where
 * that left them, when the page itself is back where it was. Whatever was moved or deleted since stays as it is.
 */
export async function takeFromTrash(db: D1Database, id: string, parent?: string, lifted?: Lifted): Promise<void> {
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
  await batch(db, [
    ...takeOver(sql`${tree} select ${id}, id from above where id not in (select id from there where id is not null)`),
    // Asked while it is still in the trash: whoever sends the same twice puts nothing under it that was moved out since.
    ...(lifted?.under.length
      ? [
          sql`${tree} update artifacts set parent = ${id}
            where id in ${among(lifted.under)} and deleted_at is null and parent is ${lifted.above}
              and project is ${project} and (select id from place) is ${lifted.above}
              and exists (select 1 from artifacts where id = ${id} and deleted_at is not null)`,
        ]
      : []),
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

// --- The daily cleanup ---

/** The pages that have been in the trash since before `cutoff`, with their versions. What else they have goes before. */
export const purgePages = (cutoff: string): Sql[] => [
  sql`delete from versions where artifact_id in ${purged(cutoff)}`,
  sql`delete from artifacts where deleted_at is not null and deleted_at <= ${cutoff}`,
];

/** Leaves of each page its newest versions, `keep` of them. Among them is always the current one. */
export const pruneVersions = (db: D1Database, keep: number): Promise<number> =>
  run(
    db,
    sql`delete from versions where rowid in (select rowid from (
      select rowid, row_number() over (partition by artifact_id order by version desc) as rank from versions
    ) where rank > ${keep})`,
  );
