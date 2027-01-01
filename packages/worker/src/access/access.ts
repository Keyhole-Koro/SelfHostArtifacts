import { OWNERS_LABELS, type OwnersLabel } from "@codesk/shared";
import { joined, type Sql, sql } from "../core/sql.ts";
import type { Actor } from "../core/work.ts";

/**
 * Who may see and change what, as conditions for SQL. Every query about pages or projects that somebody gets to see has
 * one of them in its `where`: what is taken out afterwards makes a list shorter than its `limit`, and a count tells
 * people what they may not see.
 *
 * The owner may do everything, and so may agents and the daily cleanup, who act for the owner. Somebody invited sees a
 * page if its project is open to them (a project is open to everybody, or to its members), and if every restriction on
 * the page and on the pages above it lets them in. They change it if they are also an editor of its project, and each of
 * those restrictions lets them edit; pages with design instructions only the owner changes, because agents follow them.
 */

/** Whether they may do everything. */
export const isOwner = (who: Actor): boolean =>
  who.type === "device" || who.type === "system" || (who.type === "user" && who.role === "root");

/** The owner themselves, signed in at a screen, and no agent of theirs: what only they can say for themselves. */
export const isOwnerInPerson = (who: Actor): boolean => who.type === "user" && who.role === "root";

/** They see the project whose name is in `column`; null stands for no project, which is open to all who are signed in. */
export function projectVisibleTo(who: Actor, column: Sql): Sql {
  if (isOwner(who)) return sql`true`;
  if (who.type !== "user") return sql`false`;
  return sql`(${column} is null or ${column} not in (select s.name from spaces s where s.access = 'members'
    and not exists (select 1 from space_members m where m.space = s.name and m.user_id = ${who.id})))`;
}

/** They may add pages to the project whose name is in `column`, and move them about in it. */
export function projectChangeableBy(who: Actor, column: Sql): Sql {
  if (isOwner(who)) return sql`true`;
  if (who.type !== "user") return sql`false`;
  return sql`${column} in (select space from space_members where user_id = ${who.id} and role = 'editor')`;
}

/** The same as a question of its own, for a screen that asks it together with others. */
export const mayChangeQuery = (who: Actor, project: string | null): Sql<{ may: number }> =>
  sql`select ${projectChangeableBy(who, sql`${project}`)} as may`;

/** They see the page `a` of the query, which is not in the trash. */
export function visibleTo(who: Actor, a: Sql = sql`a`): Sql {
  if (isOwner(who)) return sql`true`;
  if (who.type !== "user") return sql`false`;
  const keptFromThem = sql`r.restriction = 'view'
    and not exists (select 1 from page_access p where p.artifact_id = r.id and p.user_id = ${who.id})`;
  return sql`(${projectVisibleTo(who, sql`${a}.project`)} and ${a}.id not in (${withThoseBelow(keptFromThem)}))`;
}

/** The page `a` of the query is as open as one in `project` that has a public link: kept from nobody who sees that one. */
export const openBeside = (project: string | null, a: Sql = sql`a`): Sql =>
  sql`((${a}.project is null or ${a}.project is ${project}
      or ${a}.project not in (select s.name from spaces s where s.access = 'members'))
    and ${a}.id not in (${withThoseBelow(sql`r.restriction = 'view'`)}))`;

/** They may change the page `a` of the query, which they see. */
export function changeableBy(who: Actor, a: Sql = sql`a`): Sql {
  if (isOwner(who)) return sql`true`;
  if (who.type !== "user") return sql`false`;
  const lockedForThem = sql`r.restriction in ('view', 'edit')
    and not exists (select 1 from page_access p where p.artifact_id = r.id and p.user_id = ${who.id} and p.can = 'edit')`;
  return sql`(${projectChangeableBy(who, sql`${a}.project`)} and ${a}.id not in (${withThoseBelow(lockedForThem)})
    and not exists (${ownersLabelOf(sql`${a}.id`)}))`;
}

const OWNERS = joined(
  OWNERS_LABELS.map((label) => sql`${label}`),
  ", ",
);
/** The label by which the page with this id, or with the one in a column, is the owner's alone (pages/owners.ts). */
export const ownersLabelOf = (page: Sql | string): Sql<{ label: OwnersLabel }> =>
  sql`select l.label from labels l where l.artifact_id = ${page} and l.label in (${OWNERS})`;

/** The pages `r` for which `restricted` holds, and all under them. The "+" keeps SQLite to the index on parent. */
const withThoseBelow = (restricted: Sql): Sql => sql`with recursive shut(id) as (
    select r.id from artifacts r where r.deleted_at is null and ${restricted}
    union select below.id from artifacts below join shut on below.parent = shut.id where +below.deleted_at is null
  ) select id from shut`;

/** The people `u` of a query who see this project, or the one in a column; null stands for none. */
export const whoSeesProject = (project: string | null | Sql): Sql => sql`(u.role = 'root' or ${project} is null
    or not exists (select 1 from spaces s where s.name = ${project} and s.access = 'members')
    or exists (select 1 from space_members m where m.space = ${project} and m.user_id = u.id))`;

/** The people `u` of a query who see the page with this id, or with the one in a column. */
export const whoSees = (page: string | Sql): Sql => sql`(u.role = 'root' or (
    not exists (select 1 from artifacts a join spaces s on s.name = a.project and s.access = 'members'
      where a.id = ${page} and not exists (select 1 from space_members m where m.space = s.name and m.user_id = u.id))
    and not exists (
      with recursive up(id, parent, restriction) as (
        select id, parent, restriction from artifacts where id = ${page}
        union select above.id, above.parent, above.restriction from artifacts above join up on above.id = up.parent)
      select 1 from up where restriction = 'view'
        and not exists (select 1 from page_access p where p.artifact_id = up.id and p.user_id = u.id))))`;
