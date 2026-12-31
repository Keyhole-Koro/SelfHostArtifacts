import type { ProjectLook } from "@codesk/shared";
import { isOwner, projectVisibleTo, visibleTo } from "../access/access.ts";
import { type Sql, sql } from "../core/sql.ts";
import type { Actor, Reader } from "../core/work.ts";
import { waitingByProject } from "../issues/whose.ts";
import type { RailProject } from "../ui/frame.ts";

/** A row for each project in which there is something for whoever looks. The site shows them at the side of every screen. */
export interface RailRow {
  name: string;
  /** JSON. A newer version of the site can have written it in another form: then it is null too. */
  look: string | null;
  waiting: number;
  /** An agent has an idea for its screen. */
  idea: number;
}

/** That whoever looks sees a page in the project whose name is in `column`. */
export const hasPageFor = (actor: Actor, column: Sql): Sql =>
  sql`exists (select 1 from artifacts a where a.project = ${column} and a.deleted_at is null and ${visibleTo(actor)})`;

/** That there is such a project for whoever looks: it keeps issues, or has a page that they see. */
export const isThereFor = (actor: Actor, column: Sql): Sql =>
  sql`${projectVisibleTo(actor, column)} and (exists (select 1 from issue_trackers t where t.project = ${column})
    or ${hasPageFor(actor, column)})`;

/** With how many issues wait for them in each. Ideas are told to the owner only: nobody else can answer. */
export const railQuery = ({ actor }: Pick<Reader, "actor">): Sql<RailRow> =>
  sql`select s.name, case json_type(c.shape, '$.look') when 'object' then json_extract(c.shape, '$.look') end as look,
      coalesce(w.waiting, 0) as waiting, ${isOwner(actor) ? sql`i.project is not null` : sql`0`} as idea
    from spaces s
    left join fronts f on f.project = s.name
    left join front_changes c on c.project = f.project and c.n = f.n
    left join (${waitingByProject(actor)}) w on w.project = s.name
    left join (select project from front_changes where state = 'waits' group by +project) i on i.project = s.name
    where ${isThereFor(actor, sql`s.name`)}
    order by s.name collate nocase, s.name`;

export const railProjects = (rows: readonly RailRow[]): RailProject[] =>
  rows.map(({ name, look, waiting, idea }) => ({
    name,
    waiting,
    idea: !!idea,
    look: look ? (JSON.parse(look) as ProjectLook) : undefined,
  }));
