import type { FrontStep, Shape } from "@artifact/shared";
import { daysBefore } from "../core/days.ts";
import { all, batch, first, run, type Sql, sql } from "../core/sql.ts";
import type { Actor } from "../core/work.ts";
import { OPEN } from "../issues/rows.ts";
import type { Standard } from "./standard.ts";

/** How much there is in a project. */
export interface Counts {
  pages: number;
  /** Open ones. */
  issues: number;
  /** Those of them that wait for the owner to decide something. */
  waiting: number;
}

export interface FrontRow {
  project: string;
  /** Null: nobody has opened the front yet, and the standard one is not chosen. */
  standard: Standard | null;
  n: number;
  newest: number;
  hosts: string[];
  /** Null: the standard one. */
  shape: Shape | null;
  counts: Counts;
}

export type ChangeState = "counts" | "waits" | "turned_down" | "lapsed" | "withdrawn" | "looked";

export interface ChangeRow {
  project: string;
  n: number;
  state: ChangeState;
  base: number;
  steps: FrontStep[];
  shape: Shape;
  idea: string[] | null;
  /** Of an idea that counted at once. */
  mark: "new" | "kept" | "unwanted" | null;
  undoes: number | null;
  what: string;
  why: string | null;
  asked: string | null;
  answer: string | null;
  counts: Counts;
  author_user: string | null;
  author_device: string | null;
  author_name: string;
  created_at: string;
  decided_at: string | null;
}

export interface WishRow {
  id: number;
  project: string;
  text: string;
  created_at: string;
}

type Stored = Record<string, string | number | null>;
/** Rows as they are read, before `frontOfRow` and `changeOf`. */
export type StoredFront = Stored & { readonly stored?: "front" };
export type StoredChange = Stored & { readonly stored?: "change" };

/** One row for every name; whether there is such a project is asked elsewhere. */
export const frontQuery = (project: string): Sql =>
  sql`select f.standard, coalesce(f.n, 0) as n, coalesce(f.newest, 0) as newest, coalesce(f.hosts, '[]') as hosts, c.shape,
        (select count(*) from artifacts where project = p.name and deleted_at is null) as pages,
        (select count(*) from issues where project = p.name and state in ${OPEN} and deleted_at is null) as issues,
        (select count(*) from issues where project = p.name and state in ${OPEN} and deleted_at is null and decision_at is not null) as waiting
      from (select ${project} as name) p left join fronts f on f.project = p.name
        left join front_changes c on c.project = f.project and c.n = f.n`;

export function frontOfRow(project: string, row: Stored): FrontRow {
  const { standard, n, newest, hosts, shape, pages, issues, waiting } = row;
  return {
    project,
    standard: standard as Standard | null,
    n: n as number,
    newest: newest as number,
    hosts: JSON.parse(hosts as string),
    shape: shape ? JSON.parse(shape as string) : null,
    counts: { pages, issues, waiting } as Counts,
  };
}

/** The front of a project, with the shape in force. */
export const readFront = async (db: D1Database, project: string): Promise<FrontRow> =>
  frontOfRow(project, (await first<Stored>(db, frontQuery(project)))!);

/** From now on the project has this standard front, unless somebody was faster. */
export const keepStandard = (db: D1Database, project: string, standard: Standard): Promise<number> =>
  run(db, sql`insert or ignore into fronts (project, standard) values (${project}, ${standard})`);

const COLUMNS = sql`project, n, state, base, steps, shape, idea, mark, undoes, what, why, asked, answer, counts,
  author_user, author_device, author_name, created_at, decided_at`;

export const changeOf = (row: Stored): ChangeRow =>
  ({
    ...row,
    steps: JSON.parse(row["steps"] as string),
    shape: JSON.parse(row["shape"] as string),
    idea: row["idea"] ? JSON.parse(row["idea"] as string) : null,
    counts: JSON.parse(row["counts"] as string),
  }) as unknown as ChangeRow;

/** The change that waits for the owner's word, and those that are still marked as new. */
export const openChangesQuery = (project: string): Sql =>
  sql`select ${COLUMNS} from front_changes where project = ${project} and (state = 'waits' or mark = 'new') order by n desc`;

/** The changes of a project, the newest first. */
export const changesQuery = (project: string, limit: number): Sql =>
  sql`select ${COLUMNS} from front_changes where project = ${project} order by n desc limit ${limit}`;

export const changesOf = async (db: D1Database, project: string, limit: number): Promise<ChangeRow[]> =>
  (await all<Stored>(db, changesQuery(project, limit))).map(changeOf);

export const changeQuery = (project: string, n: number): Sql =>
  sql`select ${COLUMNS} from front_changes where project = ${project} and n = ${n}`;

export async function changeBy(db: D1Database, project: string, n: number): Promise<ChangeRow | undefined> {
  const row = await first<Stored>(db, changeQuery(project, n));
  return row && changeOf(row);
}

/** How far back `changesSince` goes: whoever read the front before that is told less about who changed it. */
const MOST_SINCE = 100;

/** The changes that came into force after change `n`, the newest first. Each was made on the one that comes next. */
export async function changesSince(db: D1Database, project: string, n: number): Promise<ChangeRow[]> {
  const rows = await all<Stored>(
    db,
    sql`with recursive since (at, place) as (
        select n, 1 from fronts where project = ${project} and n <> ${n}
        union all
        select base, place + 1 from since join front_changes on project = ${project} and n = at
          where base <> ${n} and place < ${MOST_SINCE})
      select ${COLUMNS} from since join front_changes on project = ${project} and n = at order by place`,
  );
  return rows.map(changeOf);
}

/** What the rules of consent need to know: all that was turned down, what waits, and the last idea that counted at once. */
export async function decisionsOf(db: D1Database, project: string): Promise<ChangeRow[]> {
  const rows = await all<Stored>(
    db,
    sql`select ${COLUMNS} from front_changes where project = ${project} and (state in ('waits', 'turned_down') or mark is not null)
      order by n desc limit 100`,
  );
  return rows.map(changeOf);
}

// --- Changing ---

/** Holds while the front is as it was read: nobody else's change came to count, and no number was given. */
const unchanged = ({ project, n, newest }: Pick<FrontRow, "project" | "n" | "newest">): Sql =>
  sql`exists (select 1 from fronts where project = ${project} and n = ${n} and newest = ${newest})`;

export type NewChange = Omit<ChangeRow, "project" | "n" | "answer" | "author_user" | "author_device" | "author_name">;

/** What goes with a new change. */
interface Along {
  /** The hosts that the front has led to, with it. */
  hosts: string[];
  /** The change that has been waiting, and that it takes the place of. */
  instead?: number;
  /** The wish that it deals with. */
  wish?: number;
  /** It takes back an idea that the owner does not want: what they say to it. */
  unwanted?: string | null;
}

/** Adds a change to a front, and puts it in force if it counts. False: the front is not any more as it was read, and nothing was written. */
export async function insertChange(
  db: D1Database,
  read: FrontRow,
  change: NewChange,
  by: Actor,
  { hosts, instead, wish, unwanted }: Along,
): Promise<boolean> {
  const { project } = read;
  const n = read.newest + 1;
  const name = "name" in by ? by.name : "the site";
  const [added] = await batch(db, [
    sql`insert into front_changes (${COLUMNS})
      select ${project}, ${n}, ${change.state}, ${change.base}, ${JSON.stringify(change.steps)}, ${JSON.stringify(change.shape)},
        ${change.idea && JSON.stringify(change.idea)}, ${change.mark}, ${change.undoes}, ${change.what}, ${change.why},
        ${change.asked}, null, ${JSON.stringify(change.counts)}, ${by.type === "user" ? by.id : null},
        ${by.type === "device" ? by.id : null}, ${name}, ${change.created_at}, ${change.decided_at}
      where ${unchanged(read)}`,
    sql`update front_changes set state = 'withdrawn', decided_at = ${change.created_at}
      where project = ${project} and n = ${instead ?? null} and state = 'waits' and ${unchanged(read)}`,
    sql`update front_wishes set done_at = ${change.created_at}, change = ${n}
      where project = ${project} and id = ${wish ?? null} and done_at is null and ${unchanged(read)}`,
    sql`update front_changes set mark = ${unwanted === undefined ? null : "unwanted"}, answer = ${unwanted ?? null}
      where project = ${project} and n = ${change.undoes} and mark = 'new' and ${unchanged(read)}`,
    // Last, as from here on the front is not as it was read.
    sql`update fronts set newest = ${n}, ${change.state === "counts" ? sql`n = ${n}, hosts = ${JSON.stringify(hosts)}` : sql`n = n`}
      where project = ${project} and n = ${read.n} and newest = ${read.newest}`,
  ]);
  return added === 1;
}

/** A change that waited begins to count, as it goes into the front that is there now. */
export async function acceptChange(
  db: D1Database,
  read: FrontRow,
  change: Pick<ChangeRow, "n" | "steps" | "shape">,
  { hosts, answer, now }: { hosts: string[]; answer: string | null; now: string },
): Promise<boolean> {
  const [accepted] = await batch(db, [
    sql`update front_changes set state = 'counts', base = ${read.n}, steps = ${JSON.stringify(change.steps)},
        shape = ${JSON.stringify(change.shape)}, answer = ${answer}, decided_at = ${now}
      where project = ${read.project} and n = ${change.n} and state = 'waits' and ${unchanged(read)}`,
    sql`update fronts set n = ${change.n}, hosts = ${JSON.stringify(hosts)}
      where project = ${read.project} and n = ${read.n} and newest = ${read.newest}
        and exists (select 1 from front_changes where project = ${read.project} and n = ${change.n} and state = 'counts')`,
  ]);
  return accepted === 1;
}

/** A change that waited will not count: the owner said no, or whoever made it took it back. */
export const closeChange = (
  db: D1Database,
  { project, n }: Pick<ChangeRow, "project" | "n">,
  { state, answer, now }: { state: "turned_down" | "withdrawn"; answer: string | null; now: string },
): Promise<number> =>
  run(
    db,
    sql`update front_changes set state = ${state}, answer = ${answer}, decided_at = ${now}
      where project = ${project} and n = ${n} and state = 'waits'`,
  );

/** A change that was turned down waits again. Only one waits at a time. */
export const reopenChange = (db: D1Database, { project, n }: Pick<ChangeRow, "project" | "n">): Promise<number> =>
  run(
    db,
    sql`update front_changes set state = 'waits', answer = null, decided_at = null
      where project = ${project} and n = ${n} and state = 'turned_down'
        and not exists (select 1 from front_changes where project = ${project} and state = 'waits')`,
  );

// --- The mark on what is new ---

/** After the owner has opened a front on this many days, what is new in it is not new any more. */
const DAYS_NEW = 3;

/** The owner opened the front today. */
export const seeMarked = (db: D1Database, project: string, today: string): Promise<number> =>
  run(
    db,
    sql`update front_changes set seen = seen + 1, seen_on = ${today}, mark = case when seen + 1 >= ${DAYS_NEW} then 'kept' else mark end
      where project = ${project} and mark = 'new' and seen_on is not ${today}`,
  );

export const keepMarked = (db: D1Database, project: string, n: number): Promise<number> =>
  run(db, sql`update front_changes set mark = 'kept' where project = ${project} and n = ${n} and mark = 'new'`);

// --- Wishes ---

export const wishBy = (db: D1Database, project: string, id: number): Promise<WishRow | undefined> =>
  first(
    db,
    sql`select id, project, text, created_at from front_wishes where project = ${project} and id = ${id} and done_at is null`,
  );

export const openWishesQuery = (project: string): Sql =>
  sql`select id, project, text, created_at from front_wishes where project = ${project} and done_at is null order by id`;

export const openWishes = (db: D1Database, project: string): Promise<WishRow[]> => all(db, openWishesQuery(project));

export const insertWish = (db: D1Database, project: string, text: string, now: string): Promise<number> =>
  run(db, sql`insert into front_wishes (project, text, created_at) values (${project}, ${text}, ${now})`);

export const deleteWish = (db: D1Database, project: string, id: number): Promise<number> =>
  run(db, sql`delete from front_wishes where project = ${project} and id = ${id} and done_at is null`);

// --- Where somebody stopped ---

const DAYS_REMEMBERED = 90;

export const visited = (db: D1Database, userId: string, pageId: string, now: string): Promise<number> =>
  run(
    db,
    sql`insert into visits (user_id, artifact_id, at) values (${userId}, ${pageId}, ${now})
      on conflict (user_id, artifact_id) do update set at = excluded.at`,
  );

// --- The daily cleanup ---

/** A change that waits this long without a word waits no longer. */
const DAYS_WAITING = 30;

export const expireFronts = (now: Date): Sql[] => [
  sql`update front_changes set state = 'lapsed', decided_at = ${now.toISOString()}
    where state = 'waits' and created_at <= ${daysBefore(now, DAYS_WAITING)}`,
  sql`delete from visits where at <= ${daysBefore(now, DAYS_REMEMBERED)}
    or artifact_id not in (select id from artifacts)`,
];
