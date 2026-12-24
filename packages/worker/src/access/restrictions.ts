/**
 * Restrictions: a page can be restricted for editing (only the people listed with "edit" change it), or for viewing
 * (only the people listed see it; those listed with "edit" also change it). One holds for the pages under it too. What
 * follows from them is in access.ts.
 */
import type { Viewer } from "../core/app.ts";

export type Restriction = "edit" | "view";
export type Can = "view" | "edit";
type Who = Pick<Viewer, "userId" | "role">;

export interface PathRestriction {
  id: string;
  title: string;
  restriction: Restriction;
  /** On the page itself, not on a page above it. */
  own: boolean;
}

/** The restrictions on a page and on the pages above it, nearest first. */
export async function restrictionsOn(db: D1Database, id: string): Promise<PathRestriction[]> {
  const { results } = await db
    .prepare(
      `with recursive path(id, parent, title, restriction, depth) as (
         select id, parent, title, restriction, 0 from artifacts where id = ?
         union all
         select a.id, a.parent, a.title, a.restriction, p.depth + 1 from artifacts a join path p on a.id = p.parent where p.depth < 100
       ) select id, title, restriction, depth from path where restriction is not null order by depth`,
    )
    .bind(id)
    .all<{ id: string; title: string; restriction: Restriction; depth: number }>();
  return results.map((r) => ({ id: r.id, title: r.title, restriction: r.restriction, own: r.depth === 0 }));
}

export interface AccessRow {
  user_id: string;
  name: string;
  can: Can;
}

export async function listAccess(db: D1Database, id: string): Promise<AccessRow[]> {
  const { results } = await db
    .prepare(
      "select p.user_id, u.name, p.can from page_access p join users u on u.id = p.user_id where p.artifact_id = ? order by u.name",
    )
    .bind(id)
    .all<AccessRow>();
  return results;
}

/** Sets how a page is restricted; whoever restricts it (unless the owner) stays able to change it. */
export async function setRestriction(
  db: D1Database,
  id: string,
  restriction: Restriction | null,
  by: Who,
): Promise<void> {
  await db.batch([
    db.prepare("update artifacts set restriction = ? where id = ?").bind(restriction, id),
    ...(restriction && by.role !== "root"
      ? [
          db
            .prepare(
              "insert into page_access (artifact_id, user_id, can) values (?, ?, 'edit') on conflict (artifact_id, user_id) do update set can = 'edit'",
            )
            .bind(id, by.userId),
        ]
      : []),
  ]);
}

export async function setAccess(db: D1Database, id: string, userId: string, can: Can | null): Promise<void> {
  await (can
    ? db
        .prepare(
          "insert into page_access (artifact_id, user_id, can) values (?, ?, ?) on conflict (artifact_id, user_id) do update set can = excluded.can",
        )
        .bind(id, userId, can)
    : db.prepare("delete from page_access where artifact_id = ? and user_id = ?").bind(id, userId)
  ).run();
}

/**
 * Statements with which pages take over the restrictions of pages that will no longer be above them, so
 * nobody gains access to them: each gets the stronger restriction, and each person the least of what the
 * pages let them do. `gone` selects these pairs (page, above); run them before the tree changes.
 */
export function takeOver(db: D1Database, gone: string, ...binds: (string | null)[]): D1PreparedStatement[] {
  // can: 2 change, 1 see, 0 nothing. A page's own restriction counts too, if it takes over another.
  const rules = `with recursive gone(page, above) as (${gone}),
    taken(page, id, restriction) as (
      select g.page, a.id, a.restriction from gone g join artifacts a on a.id = g.above where a.restriction is not null),
    rules as (
      select * from taken union select t.page, a.id, a.restriction from taken t join artifacts a on a.id = t.page where a.restriction is not null),
    people(page, user_id) as (select distinct r.page, p.user_id from rules r join page_access p on p.artifact_id = r.id),
    least(page, user_id, can, seeing) as (
      select r.page, u.user_id, min(case when p.can = 'edit' then 2 when p.can = 'view' or r.restriction = 'edit' then 1 else 0 end), max(r.restriction = 'view')
      from rules r join people u on u.page = r.page left join page_access p on p.artifact_id = r.id and p.user_id = u.user_id
      group by r.page, u.user_id),
    listed as (select * from least where can = 2 or (can = 1 and seeing))`;
  return [
    `insert into page_access (artifact_id, user_id, can) select page, user_id, case can when 2 then 'edit' else 'view' end from listed
     where true on conflict (artifact_id, user_id) do update set can = excluded.can`,
    `delete from page_access where artifact_id in (select page from taken)
     and not exists (select 1 from listed l where l.page = page_access.artifact_id and l.user_id = page_access.user_id)`,
    `update artifacts set restriction = s.restriction
     from (select r.page, case when max(r.restriction = 'view') then 'view' else 'edit' end as restriction from rules r group by r.page) s where s.page = artifacts.id`,
  ].map((sql) => db.prepare(`${rules} ${sql}`).bind(...binds));
}

export function purgeAccessStatements(db: D1Database, cutoff: string): D1PreparedStatement[] {
  return [
    db
      .prepare(
        "delete from page_access where artifact_id in (select id from artifacts where deleted_at is not null and deleted_at <= ?)",
      )
      .bind(cutoff),
  ];
}
