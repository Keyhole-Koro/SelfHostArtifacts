import { ISSUE_STATES } from "@rolltop/shared";
import { isOwner, projectVisibleTo, visibleTo } from "../access/access.ts";
import { type Sql, sql } from "../core/sql.ts";
import type { Actor, Reader } from "../core/work.ts";
import { WORK_PULSE } from "../issues/work.ts";
import { hasPageFor, isThereFor } from "../projects/rail.ts";

/**
 * A few words that change when something changes that the screens of a project show. A screen that stays open asks for
 * them twice a minute (ui/frame/fresh.browser.ts), and reads everything again only when they are others: they cost some
 * rows, a screen thousands, and Cloudflare's free plan has 5 million a day. They do not tell everything, such as that a
 * page was moved; that shows with the next whole look.
 *
 * One of them is apart from the others (`work`): it changes with the conversations that work on issues, which is with
 * every turn of an agent. A screen puts only its marks anew then (issues/screens/work.ts), as it would read thousands of
 * rows a hundred times a day else. It is that of all projects that they see: the marks are read for all of them at once.
 */
export type PulseRow = Record<string, string | number | null>;

/** How many ideas of agents wait for the owner, in all projects: each shows at the rail. */
const IDEAS = sql`(select count(*) from front_changes where state = 'waits')`;
/** When an issue changed last: anywhere, and in the project `s` of a query. */
const ANY_ISSUE = sql`(select updated_at from issues order by updated_at desc limit 1)`;
const ITS_ISSUE = sql`(select max(at) from (select (select updated_at from issues where project = s.name and state = value
  order by updated_at desc limit 1) as at from json_each(${JSON.stringify(ISSUE_STATES)})))`;
/** What no issue tells by its own time, such as a new day for a milestone. */
const ITS_NEWS = sql`(select changed_at from issue_trackers where project = s.name)`;
/** By which the number at the bell changes: what they were told last, and when they read any of it. */
const itsBell = (actor: Actor): Sql => {
  const theirs = sql`from notifications where user_id = ${actor.type === "user" ? actor.id : null}`;
  return sql`(select created_at ${theirs} and read_at is null order by created_at desc limit 1) as told,
    (select max(read_at) ${theirs}) as read`;
};
/** When something happened last on a page that they see. */
const pageIn = (actor: Actor, project: Sql): Sql =>
  sql`(select v.at from activity v join artifacts a on a.id = v.artifact_id where v.project is ${project}
    and a.deleted_at is null and ${visibleTo(actor)} order by v.at desc limit 1)`;

/** No row: there is no such project for whoever asks. */
export function pulseQuery({ actor }: Pick<Reader, "actor">, project: string): Sql<PulseRow> {
  // The owner has the numbers of all projects at the rail, and is the only one who hears of ideas and wishes.
  const issue = isOwner(actor) ? ANY_ISSUE : ITS_ISSUE;
  const more = isOwner(actor)
    ? sql`, (select deleted_at from artifacts where project = s.name and deleted_at is not null
          order by deleted_at desc limit 1) as trashed,
        coalesce(f.newest, 0) as newest,
        ${IDEAS} as ideas,
        (select count(*) from front_wishes where done_at is null and project = s.name) as wishes`
    : sql``;
  // Somebody invited is shown no front where there is nothing for them (around.ts), so nothing is told of it either.
  const isShown = isOwner(actor)
    ? sql`true`
    : sql`(exists (select 1 from issues where project = s.name and deleted_at is null) or ${hasPageFor(actor, sql`s.name`)})`;
  return sql`select ${itsBell(actor)}, ${issue} as issue, ${pageIn(actor, sql`s.name`)} as page, ${ITS_NEWS} as other,
      coalesce(f.n, 0) as front${more}, ${WORK_PULSE({ actor })} as work
    from spaces s left join fronts f on f.project = s.name and ${isShown}
    where s.name = ${project} and ${isThereFor(actor, sql`s.name`)}`;
}

/** The same for the screens of the whole site. Whoever does not see all of it is told of each project that they see. */
export const sitePulseQuery = ({ actor }: Pick<Reader, "actor">): Sql<PulseRow> =>
  isOwner(actor)
    ? sql`select ${itsBell(actor)}, ${ANY_ISSUE} as issue, (select at from activity order by at desc limit 1) as page,
        (select max(changed_at) from issue_trackers) as other, ${IDEAS} as ideas,
        (select deleted_at from artifacts where deleted_at is not null order by deleted_at desc limit 1) as trashed,
        ${WORK_PULSE({ actor })} as work`
    : sql`select ${itsBell(actor)}, max(issue) as issue, max(page) as page, max(other) as other,
        ${WORK_PULSE({ actor })} as work from (
        select ${ITS_ISSUE} as issue, ${pageIn(actor, sql`s.name`)} as page, ${ITS_NEWS} as other
          from spaces s where ${projectVisibleTo(actor, sql`s.name`)}
        union all select null, ${pageIn(actor, sql`null`)}, null)`;

export const pulseOf = ({ work: _, ...row }: PulseRow = {}): string =>
  Object.values(row)
    .map((word) => word ?? "-")
    .join(" ");

/** The word for the conversations, and where a screen asks for its marks when that is another one. */
export const marksOf = (row: PulseRow | undefined): { now: string; at: string } => ({
  now: String(row?.["work"] ?? "-"),
  at: "/issues/work",
});

/** What a screen is answered that asks whether anything is new. */
export const pulseAnswer = (row: PulseRow | undefined, pulse = pulseOf(row)): { pulse: string; marks: string } => ({
  pulse,
  marks: marksOf(row).now,
});
