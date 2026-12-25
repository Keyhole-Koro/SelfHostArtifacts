import { ISSUE_STATES } from "@artifact/shared";
import { isOwner, visibleTo } from "../access/access.ts";
import type { Viewer } from "../core/app.ts";
import { type Sql, sql } from "../core/sql.ts";
import type { Reader } from "../core/work.ts";
import { hasPageFor, isThereFor } from "../projects/rail.ts";

/**
 * A few words that change when something changes that the screens of a project show. A screen that stays open asks for
 * them twice a minute (ui/frame/fresh.browser.ts), and reads everything again only when they are others: they cost some
 * rows, a screen thousands, and Cloudflare's free plan has 5 million a day. They do not tell everything, such as that a
 * page was moved; that shows with the next whole look.
 */
export type PulseRow = Record<string, string | number | null>;

/** No row: there is no such project for whoever asks. */
export function pulseQuery({ actor }: Pick<Reader, "actor">, project: string): Sql {
  // The owner has the numbers of all projects at the rail, and is the only one who hears of ideas and wishes.
  const issues = isOwner(actor)
    ? sql`(select updated_at from issues order by updated_at desc limit 1) as issue`
    : sql`(select max(at) from (select (select updated_at from issues where project = s.name and state = value
        order by updated_at desc limit 1) as at from json_each(${JSON.stringify(ISSUE_STATES)}))) as issue`;
  const more = isOwner(actor)
    ? sql`, (select deleted_at from artifacts where project = s.name and deleted_at is not null
          order by deleted_at desc limit 1) as trashed,
        coalesce(f.newest, 0) as newest,
        (select count(*) from front_changes where state = 'waits' and project = s.name) as waits,
        (select count(*) from front_wishes where done_at is null and project = s.name) as wishes`
    : sql``;
  // Somebody invited is shown no front where there is nothing for them (around.ts), so nothing is told of it either.
  const isShown = isOwner(actor)
    ? sql`true`
    : sql`(exists (select 1 from issues where project = s.name and deleted_at is null) or ${hasPageFor(actor, sql`s.name`)})`;
  return sql`select ${issues},
      (select v.at from activity v join artifacts a on a.id = v.artifact_id where v.project = s.name
        and a.deleted_at is null and ${visibleTo(actor)} order by v.at desc limit 1) as page,
      coalesce(f.n, 0) as front${more}
    from spaces s left join fronts f on f.project = s.name and ${isShown}
    where s.name = ${project} and ${isThereFor(actor, sql`s.name`)}`;
}

export const pulseOf = ({ unread }: Pick<Viewer, "unread">, row: PulseRow | undefined): string =>
  [unread, ...Object.values(row ?? {})].map((word) => word ?? "-").join(" ");
