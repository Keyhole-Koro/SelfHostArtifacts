import { ISSUE_STATES, type IssueState } from "@codesk/shared";
import { projectVisibleTo, visibleTo } from "../access/access.ts";
import { type Sql, sql } from "../core/sql.ts";
import type { Reader } from "../core/work.ts";
import { NEWS_LABEL } from "../pages/lists.ts";

/** What there is of a project, for its card. */
export interface ProjectRow {
  name: string;
  /** JSON, of the page that changed last: its title, and when. */
  page: string | null;
  /** JSON, of the issue that changed last: its title, when, and where it stands. */
  issue: string | null;
  standard: string | null;
  /** JSON; null: its front is the standard one. */
  shape: string | null;
}

/** The issues are in the index by state, so each state is asked for its last one. */
export const projectsQuery = ({ actor }: Pick<Reader, "actor">): Sql<ProjectRow> =>
  sql`select s.name, f.standard, c.shape,
      (select json_array(a.title, a.updated_at) from artifacts a
        where a.project = s.name and a.deleted_at is null and ${visibleTo(actor)} order by a.updated_at desc limit 1) as page,
      (select json_array(i.title, i.updated_at, i.state) from json_each(${JSON.stringify(ISSUE_STATES)}) one cross join issues i
        where i.n = (select n from issues where project = s.name and state = one.value and deleted_at is null
          order by updated_at desc limit 1)
        order by i.updated_at desc limit 1) as issue
    from spaces s left join fronts f on f.project = s.name
      left join front_changes c on c.project = f.project and c.n = f.n
    where ${projectVisibleTo(actor, sql`s.name`)}`;

/** The last thing that happened in a project. */
export interface Last {
  title: string;
  at: string;
  /** Of an issue: where it stands. */
  state?: IssueState | undefined;
}

export function lastIn({ page, issue }: Pick<ProjectRow, "page" | "issue">): Last | undefined {
  const found = [page, issue].flatMap((one) => (one ? [JSON.parse(one) as [string, string, IssueState?]] : []));
  const [last] = found.sort(([, a], [, b]) => (a < b ? 1 : -1));
  return last && { title: last[0], at: last[1], state: last[2] };
}

export interface LatestPage {
  id: string;
  title: string;
  project: string | null;
  updated_at: string;
}

/**
 * An edition of the news, which an agent writes for the owner of what happened (docs/pages.md): it has this label, is in no
 * project, and is closed. A page that somebody has given the label for reasons of their own is a page like all others.
 */
const IS_NEWS = sql`(a.project is null and a.restriction is 'view'
  and exists (select 1 from labels l where l.artifact_id = a.id and l.label = ${NEWS_LABEL}))`;

export interface Edition {
  id: string;
  title: string;
  description: string | null;
}

/** The last edition that came out since then. What is older tells no news. */
export const newsQuery = ({ actor }: Pick<Reader, "actor">, since: string): Sql<Edition> =>
  sql`select a.id, a.title, a.description from artifacts a
    where a.deleted_at is null and a.updated_at > ${since} and ${IS_NEWS} and ${visibleTo(actor)}
    order by a.updated_at desc limit 1`;

/** The pages that changed last, wherever they are. The news have a place of their own. */
export const latestQuery = ({ actor }: Pick<Reader, "actor">, limit: number): Sql<LatestPage> =>
  sql`select a.id, a.title, a.project, a.updated_at from artifacts a
    where a.deleted_at is null and ${visibleTo(actor)} and not ${IS_NEWS} order by a.updated_at desc limit ${limit}`;

/** How many pages are in no project, in a row of its own. */
export const looseQuery = ({ actor }: Pick<Reader, "actor">): Sql<{ n: number }> =>
  sql`select count(*) as n from artifacts a where a.project is null and a.deleted_at is null and ${visibleTo(actor)}`;
