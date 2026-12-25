import { type FRONT_FIELDS, type FrontKind, PRIORITY_NAMES, type Where } from "@artifact/shared";
import { visibleTo } from "../access/access.ts";
import { among, Sql, type SqlValue, sql } from "../core/sql.ts";
import type { Reader } from "../core/work.ts";
import { fits, wordsOf } from "../issues/filter.ts";
import { HOME_LABEL } from "../pages/lists.ts";

/** Who looks at the front of which project, and what they have picked in it. */
export interface Look {
  reader: Reader;
  project: string;
  /** By kind, the values of fields that narrow every block of that kind. */
  picked: Partial<Record<FrontKind, Where>>;
  /** On the full list of a kind: only the rows that have these words. */
  text?: string | undefined;
}

type Values = readonly SqlValue[];
type ByField<T> = Readonly<Record<string, T>>;

/** Where the rows of a kind are, and what stands behind its fields (FRONT_FIELDS). */
interface KindSql {
  from: Sql;
  /** What tells one of its rows from the others. */
  id: Sql;
  /** Those of a project, as far as whoever looks sees them. Whether they see the project itself is asked before. */
  inProject(look: Look): Sql;
  /** What a list shows of a field. */
  value: ByField<Sql>;
  /** That a row has one of these values in a field. */
  has: ByField<(values: Values) => Sql>;
  /** What a list is sorted by for a field, and in which order its groups come: the smallest first. */
  rank: ByField<Sql>;
  /** The order of a list that says none. */
  usual: Sql;
  /** That a row has all of some words. */
  says(text: string, look: Look): Sql;
}
/** So that the compiler tells when a field that a front can name has nothing behind it. */
type Complete<Kind extends FrontKind> = KindSql & { value: Record<keyof (typeof FRONT_FIELDS)[Kind], Sql> };

const STATE_RANK = sql`case i.state when 'in_review' then 0 when 'in_progress' then 1 when 'todo' then 2 when 'backlog' then 3
  when 'done' then 4 else 5 end`;
const PRIORITY_RANK = sql`case i.priority when 0 then 5 else i.priority end`;
/** When something last happened to an issue. What is said about a closed one afterwards does not count. */
const CHANGED = sql`coalesce(i.closed_at, i.updated_at)`;
const priorityOf = (name: SqlValue): number => (PRIORITY_NAMES as readonly SqlValue[]).indexOf(name);

const ISSUES: Complete<"issues"> = {
  from: sql`issues i join issue_trackers t on t.project = i.project`,
  id: sql`i.id`,
  inProject: ({ project }) => sql`i.project = ${project} and i.deleted_at is null`,
  value: {
    title: sql`i.title`,
    key: sql`t.key || '-' || i.number`,
    state: sql`i.state`,
    priority: sql`i.priority`,
    milestone: sql`(select name from issue_milestones where id = i.milestone)`,
    label: sql`(select json_group_array(label) from (select label from issue_labels where issue_id = i.id order by label))`,
    waiting: sql`i.decision_at is not null`,
    blocked: sql`(select json_group_array(key) from (select k.key || '-' || b.number as key from issue_links l
      join issues b on b.id = l.from_id join issue_trackers k on k.project = b.project
      where l.to_id = i.id and l.kind = 'blocks' and b.deleted_at is null and b.state not in ('done', 'canceled') order by k.key, b.number))`,
    boxes: sql`case when i.boxes then json_array(i.boxes_done, i.boxes) end`,
    pulls: sql`(select json_group_array(json_object('url', url, 'title', title, 'state', state)) from (select url, title, state
      from issue_refs where issue_id = i.id and kind = 'pull' and unlinked = 0 order by created_at, url))`,
    opened: sql`i.created_at`,
    updated: CHANGED,
  },
  has: {
    state: (values) => sql`i.state in ${among(values)}`,
    priority: (values) => sql`i.priority in ${among(values.map(priorityOf))}`,
    milestone: (values) => sql`i.milestone in (select id from issue_milestones where name in ${among(values)})`,
    label: (values) =>
      sql`exists (select 1 from issue_labels l where l.issue_id = i.id and l.label in ${among(values)})`,
    waiting: (values) => sql`(i.decision_at is not null) in ${among(values)}`,
  },
  rank: {
    state: STATE_RANK,
    priority: PRIORITY_RANK,
    // The one that is due first, then those without a day; last what is in none.
    milestone: sql`coalesce((select coalesce(due, '~') || created_at from issue_milestones where id = i.milestone), '~~')`,
    waiting: sql`i.decision_at is null`,
    opened: sql`i.created_at`,
    updated: CHANGED,
  },
  // Of those that are closed, nobody asks any more how urgent they were.
  usual: sql`${STATE_RANK}, case when i.closed_at is null then ${PRIORITY_RANK} end, ${CHANGED} desc, i.number desc`,
  says: (text, { reader }) => fits(reader.actor, { text }),
};

const PAGES: Complete<"pages"> = {
  from: sql`artifacts a`,
  id: sql`a.id`,
  inProject: ({ project, reader }) =>
    sql`a.project = ${project} and a.deleted_at is null and ${visibleTo(reader.actor)}`,
  value: {
    title: sql`a.title`,
    label: sql`(select json_group_array(label) from (select label from labels where artifact_id = a.id and label <> ${HOME_LABEL} order by label))`,
    version: sql`a.current_version`,
    by: sql`(select coalesce(u.name, d.name) from versions v left join devices d on d.id = v.created_by
      left join users u on u.id = d.user_id where v.artifact_id = a.id and v.version = a.current_version)`,
    comments: sql`(select count(*) from comments where artifact_id = a.id and reply_to is null and resolved_at is null)`,
    created: sql`a.created_at`,
    updated: sql`a.updated_at`,
  },
  has: {
    label: (values) => sql`exists (select 1 from labels l where l.artifact_id = a.id and l.label in ${among(values)})`,
  },
  rank: { title: sql`a.title`, created: sql`a.created_at`, updated: sql`a.updated_at` },
  usual: sql`a.updated_at desc`,
  says: (text) =>
    wordsOf(text)
      .map((word) => sql`instr(lower(a.title || ' ' || coalesce(a.description, '')), lower(${word}))`)
      .reduce((all, one) => sql`${all} and ${one}`, sql`true`),
};

export const KINDS: Record<FrontKind, KindSql> = { issues: ISSUES, pages: PAGES };

/** The states are named one by one because an index finds only what something is, not what it is not. */
export const OPEN = sql`state in ('backlog', 'todo', 'in_progress', 'in_review')`;

/**
 * The rows of a kind that a block is about: those that fit its `where` and what is picked, except in the field `but`. Of
 * the issues only the open ones, unless a state is named or `closed` ones are wanted as well.
 */
export function rowsOf(
  kind: FrontKind,
  look: Look,
  where: Where = {},
  { but, closed }: { but?: string; closed?: boolean } = {},
): Sql {
  const { inProject, has, says } = KINDS[kind];
  const picked = Object.entries(look.picked[kind] ?? {}).filter(([field]) => field !== but);
  const wanted = [...Object.entries(where), ...picked];
  const conditions = wanted.flatMap(([field, values]) => has[field]?.([values].flat().map(bound)) ?? []);
  if (kind === "issues" && !closed && !wanted.some(([field]) => field === "state")) conditions.push(sql`i.${OPEN}`);
  if (look.text) conditions.push(says(look.text, look));
  return [inProject(look), ...conditions].reduce((all, one) => sql`${all} and ${one}`);
}

const bound = (value: string | boolean): SqlValue => (typeof value === "boolean" ? Number(value) : value);

/** A piece of SQL as a column of this name, which is one of our own words. */
export const column = (value: Sql, name: string): Sql => new Sql(`${value.text} as "${name}"`, value.values);

export const columns = (pieces: readonly Sql[]): Sql => pieces.reduce((all, piece) => sql`${all}, ${piece}`);
