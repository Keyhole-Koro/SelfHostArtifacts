import { type FRONT_FIELDS, type FrontKind, isYesOrNo, PRIORITY_NAMES, type Where } from "@codesk/shared";
import { projectVisibleTo, visibleTo } from "../access/access.ts";
import { among, joined, Sql, type SqlValue, sql } from "../core/sql.ts";
import type { Reader } from "../core/work.ts";
import { saysAll } from "../issues/filter.ts";
import { blockersOfRow } from "../issues/links.ts";
import { NOT_BEGUN, OPEN } from "../issues/rows.ts";
import { waitsFor } from "../issues/whose.ts";
import { workOfRow } from "../issues/work.ts";
import { OPEN_THREADS } from "../pages/comments.ts";
import { HOME_LABEL } from "../pages/lists.ts";
import { namedWith, wordsOf } from "../pages/search.ts";

/** Who looks at the front of which project, and what they have picked in it. */
export interface Look extends WideLook {
  project: string;
}

/** The same for the full lists, which there are for more than one project, too. */
export interface WideLook {
  reader: Reader;
  /** Null: what is in no project. Undefined: all that the reader sees, wherever it is. */
  project: string | null | undefined;
  /** By kind, the values of fields that narrow every block of that kind. */
  picked: Partial<Record<FrontKind, Where>>;
  /** How many pages the reader sees in the project, and how many open issues, once that is known. */
  there?: Readonly<Record<FrontKind, number>>;
  /** On the full list of a kind: only the rows that have these words. */
  text?: string | undefined;
  /** The page that is read beside the blocks. A list by months has it, however old it is. */
  page?: string | undefined;
  /** The issues that have them among those that fit what is picked, once they are known (lists/counts.ts). */
  found?: readonly number[] | undefined;
}

type Values = readonly SqlValue[];
type ByField<T> = Readonly<Record<string, T>>;

/** Where the rows of a kind are, and what stands behind its fields (FRONT_FIELDS). */
interface KindSql {
  from: Sql;
  /** What tells one of its rows from the others: for the reader, and as the database numbers them. */
  id: Sql;
  row: Sql;
  /** Those of the project, as far as whoever looks sees them. Whether they see the project itself is asked before. */
  inProject(look: WideLook): Sql;
  /** What a list shows of a field, as far as whoever reads it may know. */
  value(reader: Reader): ByField<Sql>;
  /** That a row has one of these values in a field. */
  has: ByField<(values: Values, reader: Reader) => Sql>;
  /** What a list is sorted by for a field, and in which order its groups come: the smallest first. */
  rank(reader: Reader): ByField<Sql>;
  /** The order of a list that says none. */
  usual: Sql;
  /** That a row has all of some words. */
  says(text: string, look: WideLook): Sql;
}
/** So that the compiler tells when a field that a front can name has nothing behind it. */
type Complete<Kind extends FrontKind> = KindSql & {
  value(reader: Reader): Record<keyof (typeof FRONT_FIELDS)[Kind], Sql>;
};

const STATE_RANK = sql`case i.state when 'in_review' then 0 when 'in_progress' then 1 when 'todo' then 2 when 'backlog' then 3
  when 'done' then 4 else 5 end`;
const PRIORITY_RANK = sql`case i.priority when 0 then 5 else i.priority end`;
/** When something last happened to an issue. What is said about a closed one afterwards does not count. */
const CHANGED = sql`coalesce(i.closed_at, i.updated_at)`;
const KEY = sql`t.key || '-' || i.number`;
const priorityOf = (name: SqlValue): number => (PRIORITY_NAMES as readonly SqlValue[]).indexOf(name);
/** A value as a row has it, in the word that a `where` and an address have for it. */
export function wordOf(field: string, value: string | number): string | boolean {
  if (field === "priority") return PRIORITY_NAMES[Number(value)] ?? "none";
  return isYesOrNo(field) ? !!value : String(value);
}

const ISSUES: Complete<"issues"> = {
  from: sql`issues i join issue_trackers t on t.project = i.project`,
  id: KEY,
  row: sql`i.n`,
  // Every issue is in a project. So SQLite takes the index by project and state for all of them, too.
  inProject: ({ project, reader }) =>
    project === undefined
      ? sql`i.project in (select project from issue_trackers k where ${projectVisibleTo(reader.actor, sql`k.project`)})
          and i.deleted_at is null`
      : sql`i.project = ${project} and i.deleted_at is null`,
  value: ({ actor }) => ({
    project: sql`i.project`,
    title: sql`i.title`,
    key: KEY,
    state: sql`i.state`,
    priority: sql`i.priority`,
    milestone: sql`(select name from issue_milestones where id = i.milestone)`,
    label: sql`(select json_group_array(label) from (select label from issue_labels where issue_id = i.id order by label))`,
    waiting: waitsFor(actor),
    // Of one that somebody has begun, nobody asks any more.
    reviewed: sql`case when i.state in ${NOT_BEGUN} then i.reviewed_at is not null end`,
    blocked: blockersOfRow({ actor }),
    boxes: sql`case when i.boxes then json_array(i.boxes_done, i.boxes) end`,
    // The open ones first, then what was merged, the newest before the others.
    pulls: sql`(select json_group_array(json_object('url', url, 'title', title, 'state', state)) from (select url, title, state
      from issue_refs where issue_id = i.id and kind = 'pull' and unlinked = 0
      order by case state when 'open' then 0 when 'merged' then 1 else 2 end, created_at desc, url desc))`,
    opened: sql`i.created_at`,
    updated: CHANGED,
    // The conversations that work on it (issues/work.ts). No front names it: every row of an issue has it.
    work: workOfRow({ actor }),
  }),
  has: {
    state: (values) => sql`i.state in ${among(values)}`,
    priority: (values) => sql`i.priority in ${among(values.map(priorityOf))}`,
    milestone: (values) => sql`i.milestone in (select id from issue_milestones where name in ${among(values)})`,
    label: (values) =>
      sql`exists (select 1 from issue_labels l where l.issue_id = i.id and l.label in ${among(values)})`,
    waiting: (values, { actor }) => sql`${waitsFor(actor)} in ${among(values)}`,
    reviewed: (values) => sql`(i.state in ${NOT_BEGUN} and (i.reviewed_at is not null) in ${among(values)})`,
  },
  rank: ({ actor }) => ({
    state: STATE_RANK,
    priority: PRIORITY_RANK,
    // The one that is due first, then those without a day; last what is in none.
    milestone: sql`coalesce((select coalesce(due, '~') || created_at from issue_milestones where id = i.milestone), '~~')`,
    waiting: sql`not ${waitsFor(actor)}`,
    reviewed: sql`i.reviewed_at is null`,
    opened: sql`i.created_at`,
    updated: CHANGED,
  }),
  // Of those that are closed, nobody asks any more how urgent they were.
  usual: sql`${STATE_RANK}, case when i.closed_at is null then ${PRIORITY_RANK} end, ${CHANGED} desc, i.number desc`,
  says: (text, { reader }) => saysAll(reader.actor, text),
};

const PAGES: Complete<"pages"> = {
  from: sql`artifacts a`,
  id: sql`a.id`,
  row: sql`a.rowid`,
  inProject: ({ project, reader }) =>
    sql`${project === undefined ? sql`true` : sql`a.project is ${project}`} and a.deleted_at is null and ${visibleTo(reader.actor)}`,
  value: () => ({
    project: sql`a.project`,
    title: sql`a.title`,
    label: sql`(select json_group_array(label) from (select label from labels where artifact_id = a.id and label <> ${HOME_LABEL} order by label))`,
    version: sql`a.current_version`,
    by: sql`(select coalesce(u.name, d.name) from versions v left join devices d on d.id = v.created_by
      left join users u on u.id = d.user_id where v.artifact_id = a.id and v.version = a.current_version)`,
    comments: OPEN_THREADS,
    created: sql`a.created_at`,
    updated: sql`a.updated_at`,
  }),
  has: {
    label: (values) => sql`exists (select 1 from labels l where l.artifact_id = a.id and l.label in ${among(values)})`,
  },
  rank: () => ({ title: sql`a.title collate nocase`, created: sql`a.created_at`, updated: sql`a.updated_at` }),
  usual: sql`a.updated_at desc`,
  says: (text) => joined([sql`true`, ...wordsOf(text).map(namedWith)], " and "),
};

export const KINDS: Record<FrontKind, KindSql> = { issues: ISSUES, pages: PAGES };

/** What a query takes in besides the rows that fit. */
interface Beyond {
  /** Whatever is picked in this field does not count, so that its other values can be told. */
  but?: string;
  /** Closed issues as well. */
  closed?: boolean;
}

/** The rows of a kind in a project that a block is about. */
export function rowsOf(kind: FrontKind, look: WideLook, where?: Where, beyond?: Beyond): Sql {
  const inProject = KINDS[kind].inProject(look);
  // With the "+" SQLite takes the rows that were found, and does not read the whole project to come upon them.
  const there = isFound(kind, look, beyond) ? sql`+(${inProject})` : inProject;
  return sql`${there} and ${fitting(kind, look, where, beyond)}`;
}

/** Whether Look.found has all rows with the words: without one of the fields that are picked there can be more. */
const isFound = (kind: FrontKind, { found, picked }: WideLook, { but }: Beyond = {}): boolean =>
  !!found && !(but && but in (picked[kind] ?? {}));

/**
 * That a row fits the `where` of a block and what is picked. What a block names itself is not narrowed by what is picked in
 * the same field. Of the issues only the open ones fit, unless a state is named.
 */
export function fitting(kind: FrontKind, look: WideLook, where: Where = {}, beyond: Beyond = {}): Sql {
  const { has, says, row } = KINDS[kind];
  const wanted = Object.entries({ ...look.picked[kind], ...where }).filter(([field]) => field !== beyond.but);
  const conditions = wanted.flatMap(([field, values]) => has[field]?.([values].flat().map(bound), look.reader) ?? []);
  if (kind === "issues" && !beyond.closed && !wanted.some(([field]) => field === "state"))
    conditions.push(sql`i.state in ${OPEN}`);
  if (look.text)
    conditions.push(isFound(kind, look, beyond) ? sql`${row} in ${among(look.found!)}` : says(look.text, look));
  return conditions.length ? joined(conditions, " and ") : sql`true`;
}

/** How many rows a block is about. How many a project has of a kind in all is known already, and costs much to count. */
export function countOf(kind: FrontKind, look: WideLook, where: Where = {}): Sql {
  const isAll = !look.text && !Object.keys({ ...look.picked[kind], ...where }).length;
  if (isAll && look.there) return sql`${look.there[kind]}`;
  return sql`(select count(*) from ${KINDS[kind].from} where ${rowsOf(kind, look, where)})`;
}

const bound = (value: string | boolean): SqlValue => (typeof value === "boolean" ? Number(value) : value);

/** A piece of SQL as a column of this name, which is one of our own words. */
export const column = (value: Sql, name: string): Sql => new Sql(`${value.text} as "${name}"`, value.values);

export const columns = (pieces: readonly Sql[]): Sql => pieces.reduce((all, piece) => sql`${all}, ${piece}`);
