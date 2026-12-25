import { ISSUE_STATES, type IssueState } from "@artifact/shared";
import { projectVisibleTo, visibleTo } from "../access/access.ts";
import { type Sql, sql } from "../core/sql.ts";
import type { Reader } from "../core/work.ts";
import { OPEN } from "../issues/rows.ts";

/** What there is of a project, for its card. */
export interface ProjectRow {
  name: string;
  /** JSON, of the page that changed last: its title, and when. */
  page: string | null;
  /** JSON, of the issue that changed last: its title, when, and where it stands. */
  issue: string | null;
  /** It has open issues. */
  works: 0 | 1;
  standard: string | null;
  /** JSON; null: its front is the standard one. */
  shape: string | null;
}

/** The issues are in the index by state, so each state is asked for its last one. */
export const projectsQuery = ({ actor }: Pick<Reader, "actor">): Sql =>
  sql`select s.name, f.standard, c.shape,
      (select json_array(a.title, a.updated_at) from artifacts a
        where a.project = s.name and a.deleted_at is null and ${visibleTo(actor)} order by a.updated_at desc limit 1) as page,
      (select json_array(i.title, i.updated_at, i.state) from json_each(${JSON.stringify(ISSUE_STATES)}) one cross join issues i
        where i.n = (select n from issues where project = s.name and state = one.value and deleted_at is null
          order by updated_at desc limit 1)
        order by i.updated_at desc limit 1) as issue,
      exists (select 1 from issues where project = s.name and state in ${OPEN} and deleted_at is null) as works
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

/** The pages that changed last, wherever they are. */
export const latestQuery = ({ actor }: Pick<Reader, "actor">, limit: number): Sql =>
  sql`select a.id, a.title, a.project, a.updated_at from artifacts a
    where a.deleted_at is null and ${visibleTo(actor)} order by a.updated_at desc limit ${limit}`;

/** How many pages are in no project, in a row of its own. */
export const looseQuery = ({ actor }: Pick<Reader, "actor">): Sql =>
  sql`select count(*) as n from artifacts a where a.project is null and a.deleted_at is null and ${visibleTo(actor)}`;
