import type { FrontStep, Shape } from "@rolltop/shared";
import { daysBefore } from "../core/days.ts";
import { all, batch, batchUnless, first, joined, run, type Sql, sql } from "../core/sql.ts";
import type { Actor } from "../core/work.ts";
import { OPEN } from "../issues/rows.ts";
import type { KnownRow } from "./check.ts";
import type { Part } from "./ideas.ts";
import { tidy } from "./shape.ts";
import { type Standard, standardFor } from "./standard.ts";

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
  /** The standard front that it began with, or would begin with now. Null: there is nothing in the project yet. */
  standard: Standard | null;
  /** It is the one that it began with: somebody has opened the front. */
  isKept: boolean;
  n: number;
  newest: number;
  /** Null: the standard one. */
  shape: Shape | null;
  /** What the change in force says of itself, if there is one. */
  what: string | null;
  counts: Counts;
  /** It has a tracker, so issues can be filed in it. */
  keepsIssues: boolean;
  /** Some were, be they open or not. */
  hasIssues: boolean;
}

export type ChangeState = "counts" | "waits" | "turned_down" | "lapsed" | "withdrawn" | "looked";

/** `unwanted`: the owner took it away on the site. `withdrawn`: an agent did, whoever wanted that. */
export type Mark = "new" | "kept" | "unwanted" | "withdrawn";

export interface ChangeRow {
  project: string;
  n: number;
  state: ChangeState;
  base: number;
  steps: FrontStep[];
  shape: Shape;
  idea: Part[] | null;
  took_off: Part[] | null;
  /** Of an idea that counted at once. */
  mark: Mark | null;
  undoes: number | null;
  /** Of a move by hand: the first of those that are told as one. */
  began: number | null;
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
export const frontQuery = (project: string): Sql<StoredFront> =>
  sql`select coalesce(f.standard, ${standardFor(project)}) as standard, f.standard is not null as kept,
        coalesce(f.n, 0) as n, coalesce(f.newest, 0) as newest, c.shape, c.what,
        (select count(*) from artifacts where project = p.name and deleted_at is null) as pages, i.issues, i.waiting,
        exists (select 1 from issue_trackers where project = p.name) as tracked,
        exists (select 1 from issues where project = p.name and deleted_at is null) as filed
      from (select ${project} as name) p left join fronts f on f.project = p.name
        left join front_changes c on c.project = f.project and c.n = f.n
        cross join (select count(*) as issues, count(decision_at) as waiting from issues
          where project = ${project} and state in ${OPEN} and deleted_at is null) i`;

export function frontOfRow(project: string, row: Stored): FrontRow {
  const { standard, kept, n, newest, shape, what, pages, issues, waiting, tracked, filed } = row;
  return {
    project,
    standard: standard as Standard | null,
    isKept: !!kept,
    n: n as number,
    newest: newest as number,
    shape: shape ? tidy(JSON.parse(shape as string)) : null,
    what: what as string | null,
    counts: { pages, issues, waiting } as Counts,
    keepsIssues: !!tracked,
    hasIssues: !!filed,
  };
}

/** The front of a project, with the shape in force. */
export const readFront = async (db: D1Database, project: string): Promise<FrontRow> =>
  frontOfRow(project, (await first(db, frontQuery(project)))!);

/** From now on the project has this standard front, unless somebody was faster. */
export const keepStandard = (db: D1Database, project: string, standard: Standard): Promise<number> =>
  run(db, sql`insert or ignore into fronts (project, standard) values (${project}, ${standard})`);

/** The standard front that the project would begin with today. */
export const fitting = async (db: D1Database, project: string): Promise<Standard | null> =>
  (await first<{ fits: Standard | null }>(db, sql`select ${standardFor(project)} as fits`))!.fits;

const COLUMNS = sql`project, n, state, base, steps, shape, idea, took_off, mark, undoes, began, what, why, asked, answer,
  counts, author_user, author_device, author_name, created_at, decided_at`;

export const changeOf = (row: Stored): ChangeRow =>
  ({
    ...row,
    steps: JSON.parse(row["steps"] as string),
    shape: tidy(JSON.parse(row["shape"] as string)),
    idea: row["idea"] ? JSON.parse(row["idea"] as string) : null,
    took_off: row["took_off"] ? JSON.parse(row["took_off"] as string) : null,
    counts: JSON.parse(row["counts"] as string),
  }) as unknown as ChangeRow;

/** The change that waits for the owner's word, and those that are still marked as new. */
export const openChangesQuery = (project: string): Sql<StoredChange> =>
  sql`select ${COLUMNS} from front_changes where project = ${project} and (state = 'waits' or mark = 'new') order by n desc`;

/** When a change came into force, or was decided on; while it waits, when it was made. */
export const dayOf = ({ decided_at, created_at }: Pick<ChangeRow, "decided_at" | "created_at">): string =>
  decided_at ?? created_at;

/** The lines of the history, the newest first: every change, but of the moves that are told as one only the last. */
export const historyQuery = (project: string, lines: number): Sql<StoredChange> =>
  sql`select ${COLUMNS} from front_changes where project = ${project}
      and n in (select max(n) from front_changes where project = ${project} group by coalesce(began, n))
    order by coalesce(decided_at, created_at) desc, n desc limit ${lines}`;

export const historyOf = async (db: D1Database, project: string, lines: number): Promise<ChangeRow[]> =>
  (await all(db, historyQuery(project, lines))).map(changeOf);

export const changeQuery = (project: string, n: number): Sql<StoredChange> =>
  sql`select ${COLUMNS} from front_changes where project = ${project} and n = ${n}`;

/** The change in force when change `n` was made. None: there was only the standard front. */
export const baseQuery = (project: string, n: number): Sql<StoredChange> =>
  sql`select ${COLUMNS} from front_changes where project = ${project}
    and n = (select base from front_changes where project = ${project} and n = ${n})`;

export async function changeBy(db: D1Database, project: string, n: number): Promise<ChangeRow | undefined> {
  const row = await first(db, changeQuery(project, n));
  return row && changeOf(row);
}

/**
 * What came into force after change `n`, `place` by place from the newest: all of it, or only the last `most`. Each change
 * tells on which one it was made; their numbers tell nothing, as an idea can be older than what it was accepted into.
 */
const since = (project: string, n: number, most = -1): Sql =>
  sql`with recursive since (at, place) as (
      select n, 1 from fronts where project = ${project} and n <> ${n}
      union all
      select base, place + 1 from since join front_changes on project = ${project} and n = at where base <> ${n}
      limit ${most})`;

/** The changes that came into force after change `n`, the newest first. Each was made on the one that comes next. */
export async function changesSince(db: D1Database, project: string, n: number, most?: number): Promise<ChangeRow[]> {
  const rows = await all<Stored>(
    db,
    sql`${since(project, n, most)}
      select ${COLUMNS} from since join front_changes on project = ${project} and n = at order by place`,
  );
  return rows.map(changeOf);
}

/** How many blocks somebody has moved by hand since change `n`. */
export const movesQuery = (project: string, n: number, userId: string): Sql<{ moves: number }> =>
  sql`${since(project, n)} select count(*) as moves from since join front_changes on project = ${project} and n = at
    where began is not null and author_user = ${userId}`;

/** What the rules of consent go by: what waits and what was decided, then what was taken off, which can be much. */
export async function decisionsOf(db: D1Database, project: string): Promise<ChangeRow[]> {
  const rows = await all<Stored>(
    db,
    sql`select ${COLUMNS} from front_changes where project = ${project}
        and (state in ('waits', 'turned_down') or mark is not null or took_off is not null)
      order by state = 'counts' and mark is null, n desc limit 100`,
  );
  return rows.map(changeOf);
}

/** What a shape can name in a project (`KnownRow`), if it names no labels: to find those, all that was ever filed is read. */
export const knownButLabelsQuery = (project: string): Sql<KnownRow> =>
  sql`select 'milestone' as what, name from issue_milestones where project = ${project}
    union all select 'page', id from artifacts where project = ${project} and deleted_at is null`;

/** All that a shape can name there. */
export const knownQuery = (project: string): Sql<KnownRow> =>
  sql`${knownButLabelsQuery(project)}
    union all select distinct 'issues', l.label from issue_labels l join issues i on i.id = l.issue_id
      where i.project = ${project} and i.deleted_at is null
    union all select distinct 'pages', l.label from labels l join artifacts a on a.id = l.artifact_id
      where a.project = ${project} and a.deleted_at is null`;

// --- Changing ---

/** The rule that is broken by a batch for a front that is not any more as it was read (`batchUnless`). */
export const STALE = "NOT NULL constraint failed: fronts.newest";

/**
 * Change `now.n` is in force: every batch that changes a front begins with this. When the front is not as it was `read`,
 * because of somebody else's change or number, it fails, and nothing of the batch is written.
 */
export const inForce = (read: FrontRow, now: Pick<FrontRow, "n" | "newest">, holds = sql`true`): Sql =>
  sql`update fronts set n = ${now.n},
      newest = case when n = ${read.n} and newest = ${read.newest} and ${holds} then ${now.newest} end
    where project = ${read.project}`;

export type NewChange = Omit<ChangeRow, "project" | "n" | "answer" | "author_user" | "author_device" | "author_name">;

/** What becomes of the marks of earlier ideas when another front comes into force. */
export type Marks = readonly { n: number; mark: Mark }[];

const markAll = ({ project }: FrontRow, marks: Marks): Sql[] =>
  marks.map(({ n, mark }) => sql`update front_changes set mark = ${mark} where project = ${project} and n = ${n}`);

/** What goes with a new change. */
interface Along {
  marks?: Marks;
  /** What waited when an agent decided on this one, null for nothing. It has to be so still: a no to that can be one to this. */
  waiting?: number | null;
  /** The same change, when this one takes its place. */
  instead?: number;
  /** The wish that it deals with, which has to be open still. */
  wish?: number;
}

/** What adds a change to a front, and puts it in force if it counts: a batch that is right only while all is as it was read. */
export function adding(
  read: FrontRow,
  change: NewChange,
  by: Actor,
  { marks = [], waiting, instead, wish }: Along = {},
): Sql[] {
  const { project } = read;
  const n = read.newest + 1;
  const name = "name" in by ? by.name : "the site";
  const holds = [sql`true`];
  if (waiting !== undefined)
    holds.push(sql`(select max(n) from front_changes where project = ${project} and state = 'waits') is ${waiting}`);
  if (wish !== undefined)
    holds.push(
      sql`exists (select 1 from front_wishes where project = ${project} and id = ${wish} and done_at is null)`,
    );
  return [
    inForce(read, { n: change.state === "counts" ? n : read.n, newest: n }, joined(holds, " and ")),
    sql`insert into front_changes (${COLUMNS})
      values (${project}, ${n}, ${change.state}, ${change.base}, ${JSON.stringify(change.steps)}, ${JSON.stringify(change.shape)},
        ${change.idea && JSON.stringify(change.idea)}, ${change.took_off && JSON.stringify(change.took_off)}, ${change.mark},
        ${change.undoes}, ${change.began}, ${change.what}, ${change.why}, ${change.asked}, null, ${JSON.stringify(change.counts)},
        ${by.type === "user" ? by.id : null}, ${by.type === "device" ? by.id : null}, ${name}, ${change.created_at},
        ${change.decided_at})`,
    sql`update front_changes set state = 'withdrawn', decided_at = ${change.created_at}
      where project = ${project} and n = ${instead ?? null} and state = 'waits'`,
    sql`update front_wishes set done_at = ${change.created_at}, change = ${n}
      where project = ${project} and id = ${wish ?? null} and done_at is null`,
    ...markAll(read, marks),
  ];
}

/** False: the front is not any more as it was read, and nothing was written. */
export const insertChange = async (
  db: D1Database,
  read: FrontRow,
  change: NewChange,
  by: Actor,
  along: Along,
): Promise<boolean> => (await batchUnless(db, STALE, adding(read, change, by, along))) !== undefined;

/** A change that waited begins to count, as it goes into the front that is there now. False: as with `insertChange`. */
export async function acceptChange(
  db: D1Database,
  read: FrontRow,
  { n, steps, shape, took_off }: Pick<ChangeRow, "n" | "steps" | "shape" | "took_off">,
  { marks, now }: { marks: Marks; now: string },
): Promise<boolean> {
  const { project, newest } = read;
  const waits = sql`exists (select 1 from front_changes where project = ${project} and n = ${n} and state = 'waits')`;
  const accepted = await batchUnless(db, STALE, [
    inForce(read, { n, newest }, waits),
    sql`update front_changes set state = 'counts', base = ${read.n}, steps = ${JSON.stringify(steps)},
        shape = ${JSON.stringify(shape)}, took_off = ${took_off && JSON.stringify(took_off)}, decided_at = ${now}
      where project = ${project} and n = ${n}`,
    ...markAll(read, marks),
  ]);
  return accepted !== undefined;
}

/** What a change says from now on, since something that it names has got another name. */
export const rewriting = ({ project, n, base, steps, shape, idea, took_off }: ChangeRow): Sql =>
  sql`update front_changes set base = ${base}, steps = ${JSON.stringify(steps)}, shape = ${JSON.stringify(shape)},
      idea = ${idea && JSON.stringify(idea)}, took_off = ${took_off && JSON.stringify(took_off)}
    where project = ${project} and n = ${n}`;

/** The owner says no to a change that waits. None changed: it did not wait any more. */
export const refuseChange = (
  db: D1Database,
  { project, n }: Pick<ChangeRow, "project" | "n">,
  now: string,
): Promise<number> =>
  run(
    db,
    sql`update front_changes set state = 'turned_down', decided_at = ${now}
      where project = ${project} and n = ${n} and state = 'waits'`,
  );

export const explainRefusal = (
  db: D1Database,
  { project, n }: Pick<ChangeRow, "project" | "n">,
  answer: string,
): Promise<number> =>
  run(
    db,
    sql`update front_changes set answer = ${answer} where project = ${project} and n = ${n} and state = 'turned_down'`,
  );

/** An agent takes a change back that waits, as an answer to a `wish` if it says so. False: it did not wait any more. */
export async function withdrawChange(
  db: D1Database,
  { project, n }: Pick<ChangeRow, "project" | "n">,
  { wish, now }: { wish?: number; now: string },
): Promise<boolean> {
  const waits = sql`exists (select 1 from front_changes where project = ${project} and n = ${n} and state = 'waits')`;
  const [, , withdrawn] = await batch(db, [
    // The sentence that it answered is open again: nobody has done anything about it.
    sql`update front_wishes set done_at = null, change = null where project = ${project} and change = ${n} and ${waits}`,
    sql`update front_wishes set done_at = ${now}, change = ${n}
      where project = ${project} and id = ${wish ?? null} and done_at is null and ${waits}`,
    sql`update front_changes set state = 'withdrawn', decided_at = ${now}
      where project = ${project} and n = ${n} and state = 'waits'`,
  ]);
  return withdrawn === 1;
}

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

/** What an agent has added can stay. None changed: it has gone meanwhile. */
export const keepMarked = (db: D1Database, project: string, n: number): Promise<number> =>
  run(
    db,
    sql`update front_changes set mark = 'kept' where project = ${project} and n = ${n} and mark in ('new', 'kept')`,
  );

/** The owner does not want what an agent has added, of which nothing stands there any more. */
export const dropMarked = (db: D1Database, project: string, n: number): Promise<number> =>
  run(db, sql`update front_changes set mark = 'unwanted' where project = ${project} and n = ${n} and mark is not null`);

// --- Wishes ---

export const wishBy = (db: D1Database, project: string, id: number): Promise<WishRow | undefined> =>
  first(
    db,
    sql`select id, project, text, created_at from front_wishes where project = ${project} and id = ${id} and done_at is null`,
  );

export const openWishesQuery = (project: string): Sql<WishRow> =>
  sql`select id, project, text, created_at from front_wishes where project = ${project} and done_at is null order by id`;

export const openWishes = (db: D1Database, project: string): Promise<WishRow[]> => all(db, openWishesQuery(project));

export const insertWish = (db: D1Database, project: string, text: string, now: string): Promise<number> =>
  run(db, sql`insert into front_wishes (project, text, created_at) values (${project}, ${text}, ${now})`);

export const deleteWish = (db: D1Database, project: string, id: number): Promise<number> =>
  run(db, sql`delete from front_wishes where project = ${project} and id = ${id} and done_at is null`);

// --- The daily cleanup ---

/** A change that waits this long without a word waits no longer. */
const DAYS_WAITING = 30;

export const expireFronts = (now: Date): Sql[] => [
  // The sentence that such a change answered waits for an agent again.
  sql`update front_wishes set done_at = null, change = null where exists (select 1 from front_changes c
    where c.project = front_wishes.project and c.n = front_wishes.change and c.state = 'waits'
      and c.created_at <= ${daysBefore(now, DAYS_WAITING)})`,
  sql`update front_changes set state = 'lapsed', decided_at = ${now.toISOString()}
    where state = 'waits' and created_at <= ${daysBefore(now, DAYS_WAITING)}`,
];
