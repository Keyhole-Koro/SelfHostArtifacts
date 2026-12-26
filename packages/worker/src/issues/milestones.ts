/** Milestones: goals that several issues of a project lead to. A project has each name once, however it is written. */
import type { MilestoneInput } from "@rolltop/shared";
import { randomId } from "../core/encoding.ts";
import { Refusal } from "../core/refusal.ts";
import { all, batch, batchUnless, first, type Sql, sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { renameOnFront } from "../fronts/milestones.ts";
import { STALE } from "../fronts/store.ts";
import { authorOf } from "./history.ts";
import { BY_DUE, type MilestoneRow } from "./rows.ts";
import { type Change, newsIn, tell, untilWritten } from "./writing.ts";

export const listMilestones = (db: D1Database, project: string): Promise<MilestoneRow[]> =>
  all(db, sql`select m.* from issue_milestones m where m.project = ${project} order by ${BY_DUE}`);

export interface MilestoneName {
  name: string;
}

/** Those that an issue of the project can be put in: the open ones, and the one that it is in (`own`, its id). */
export const milestonesToChoose = (project: string, own: string | null = null): Sql<MilestoneName> =>
  sql`select m.name from issue_milestones m where m.project = ${project} and (m.closed_at is null or m.id = ${own})
    order by ${BY_DUE}`;

export const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

export async function needMilestone(db: D1Database, project: string, name: string): Promise<MilestoneRow> {
  const known = await listMilestones(db, project);
  const found = known.find((one) => sameName(one.name, name.replace(/\s+/g, " ").trim()));
  if (found) return found;
  throw new Refusal(
    400,
    "no_milestone",
    `${project} has no milestone "${name}".${known.length ? ` There are: ${known.map((one) => `"${one.name}"`).join(", ")}.` : ""} Make it first (issue_milestone, or: rolltop issue milestone "${name}").`,
  );
}

/** Somebody else was faster: with this milestone or its name, or with the front that names it. */
const OVERTAKEN = ["NOT NULL constraint failed: issue_milestones.name", STALE];

/** Makes a milestone, or changes the one of that name. */
export function saveMilestone(
  work: Work,
  { project, name, rename, body, due, closed }: MilestoneInput,
): Promise<Pick<MilestoneRow, "name" | "due" | "closed_at"> & { created: boolean }> {
  const { db } = work;
  return untilWritten(async () => {
    const known = await listMilestones(db, project);
    const found = known.find((one) => sameName(one.name, name));
    if (rename && !found) throw new Refusal(404, "not_found", `${project} has no milestone "${name}".`);
    if (rename && known.some((one) => one !== found && sameName(one.name, rename)))
      throw new Refusal(409, "milestone_exists", `${project} already has a milestone "${rename}".`);
    const now = new Date().toISOString();
    const is = {
      id: found?.id ?? randomId(),
      name: rename ?? found?.name ?? name,
      body: body ?? found?.body ?? "",
      due: due === undefined ? (found?.due ?? null) : due,
      closed_at: (closed ?? !!found?.closed_at) ? (found?.closed_at ?? now) : null,
    };
    // Two can save one at the same moment. When it is not as it was read any more, or its new name is not free, the name
    // is null here, and nothing is written.
    const asRead = found
      ? sql`exists (select 1 from issue_milestones where id = ${found.id} and name = ${found.name}
          and body = ${found.body} and due is ${found.due} and closed_at is ${found.closed_at})`
      : sql`true`;
    const free = sql`not exists (select 1 from issue_milestones
      where project = ${project} and name = ${is.name} collate nocase and id <> ${is.id})`;
    const written = await batchUnless(db, OVERTAKEN, [
      sql`insert into issue_milestones (id, project, name, body, due, closed_at, created_at, changed_at)
          values (${is.id}, ${project}, case when ${asRead} and ${free} then ${is.name} end, ${is.body}, ${is.due},
            ${is.closed_at}, ${now}, ${now})
        on conflict (id) do update set name = excluded.name, body = excluded.body, due = excluded.due,
          closed_at = excluded.closed_at, changed_at = excluded.changed_at`,
      newsIn(project, now),
      ...(found && found.name !== is.name ? await renameOnFront(work, project, new Map([[found.name, is.name]])) : []),
    ]);
    return written && { result: { ...is, created: !found } };
  }, `The milestones of ${project} are being changed all the time. Try again.`);
}

/** Puts an issue under a milestone, or under none (null). */
export async function changeMilestone(db: D1Database, change: Change, name: string | null): Promise<void> {
  const { issue, fields } = change;
  const to = name === null ? undefined : await needMilestone(db, issue.project, name);
  if ((to?.id ?? null) === issue.milestone) return;
  fields.milestone = to?.id ?? null;
  const from = issue.milestone
    ? await first<MilestoneRow>(db, sql`select * from issue_milestones where id = ${issue.milestone}`)
    : undefined;
  tell(change, "milestone", { from: from?.name ?? null, to: to?.name ?? null });
}

/** Its issues stay, and their histories tell that they were in it. */
export async function deleteMilestone(work: Work, id: string): Promise<void> {
  const { userId, deviceId, name } = authorOf(work);
  const now = new Date().toISOString();
  await batch(work.db, [
    sql`insert into issue_events (id, issue_id, at, actor_user, actor_device, actor_name, kind, detail)
      select lower(hex(randomblob(8))), i.id, ${now}, ${userId}, ${deviceId}, ${name}, 'milestone',
        json_object('from', m.name, 'to', null)
      from issues i join issue_milestones m on m.id = i.milestone where m.id = ${id}`,
    sql`update issues set milestone = null, updated_at = ${now}, version = version + 1 where milestone = ${id}`,
    newsIn(sql`(select project from issue_milestones where id = ${id})`, now),
    sql`delete from issue_milestones where id = ${id}`,
  ]);
}
