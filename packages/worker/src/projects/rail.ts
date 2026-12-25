import type { ProjectLook } from "@artifact/shared";
import { isOwner, projectVisibleTo, visibleTo } from "../access/access.ts";
import { sql } from "../core/sql.ts";
import type { Reader } from "../core/work.ts";
import { CLOSED } from "../issues/rows.ts";
import type { RailProject } from "../ui/frame.ts";

/** A row for each project in which there is something for whoever looks. The site shows them at the side of every screen. */
export interface RailRow {
  name: string;
  /** JSON. A newer version of the site can have written it in another form: then it is null too. */
  look: string | null;
  waiting: number;
}

/** Issues that wait are counted for the owner only: nobody else can answer. */
export const railQuery = ({ actor }: Pick<Reader, "actor">) =>
  sql`select s.name, case json_type(c.shape, '$.look') when 'object' then json_extract(c.shape, '$.look') end as look,
      ${isOwner(actor) ? sql`coalesce(w.waiting, 0)` : 0} as waiting from spaces s
    left join fronts f on f.project = s.name
    left join front_changes c on c.project = f.project and c.n = f.n
    left join (select project, count(*) as waiting from issues where decision_at is not null and deleted_at is null
      and state not in ${CLOSED} group by +project) w on w.project = s.name
    where ${projectVisibleTo(actor, sql`s.name`)} and (exists (select 1 from issue_trackers t where t.project = s.name)
      or exists (select 1 from artifacts a where a.project = s.name and a.deleted_at is null and ${visibleTo(actor)}))
    order by s.name collate nocase, s.name`;

export const railProjects = (rows: readonly RailRow[]): RailProject[] =>
  rows.map(({ name, look, waiting }) => ({
    name,
    waiting,
    look: look ? (JSON.parse(look) as ProjectLook) : undefined,
  }));
