import { visibleTo } from "../access/access.ts";
import { all, first, type Sql, sql } from "../core/sql.ts";
import type { Reader } from "../core/work.ts";
import { withLabels } from "./labels.ts";
import type { ArtifactRow } from "./store.ts";

// What there is, for whoever asks: nothing here names or counts a page that they do not see.

/** The pages `a` of a project: its name, null for the pages in none, or undefined for all pages. */
const inProject = (project: string | null | undefined): Sql =>
  project === undefined ? sql`true` : sql`a.project is ${project}`;

export interface ArtifactWithVersion extends ArtifactRow {
  allow_connect: string[];
}

interface Wanted {
  project?: string | null;
  label?: string;
  /** Only those that may connect to other hosts. */
  connecting?: boolean;
  limit: number;
}

/** Pages, the one that changed last first. */
export async function listArtifacts(
  { db, actor }: Reader,
  { project, label, connecting, limit }: Wanted,
): Promise<ArtifactWithVersion[]> {
  const rows = await all<ArtifactRow & { allow_connect: string | null }>(
    db,
    sql`select a.*, v.allow_connect from artifacts a
      join versions v on v.artifact_id = a.id and v.version = a.current_version
      where a.deleted_at is null and ${inProject(project)} and ${withLabels(label ? [label] : [])} and ${visibleTo(actor)}
        and ${connecting ? sql`json_array_length(v.allow_connect) > 0` : sql`true`}
      order by a.updated_at desc limit ${limit}`,
  );
  return rows.map((row) => ({ ...row, allow_connect: row.allow_connect ? JSON.parse(row.allow_connect) : [] }));
}

export interface MarkdownPage {
  id: string;
  title: string;
}

/** The pages of a project that are written in Markdown, by title. */
export const markdownPagesQuery = ({ actor }: Pick<Reader, "actor">, project: string | null, label?: string): Sql =>
  sql`select a.id, a.title from artifacts a
    join versions v on v.artifact_id = a.id and v.version = a.current_version
    where a.deleted_at is null and ${inProject(project)} and ${withLabels(label ? [label] : [])} and v.entry like '%.md'
      and ${visibleTo(actor)}
    order by a.title`;

export const listMarkdownPages = (reader: Reader, project: string | null, label?: string) =>
  all<MarkdownPage>(reader.db, markdownPagesQuery(reader, project, label));

export interface ProjectStats {
  /** Null stands for the pages in no project. */
  project: string | null;
  count: number;
  updated_at: string;
}

/** The projects with their pages counted, the one that changed last first. */
export const listProjects = ({ db, actor }: Reader) =>
  all<ProjectStats>(
    db,
    sql`select a.project, count(*) as count, max(a.updated_at) as updated_at from artifacts a
      where a.deleted_at is null and ${visibleTo(actor)} group by a.project order by max(a.updated_at) desc`,
  );

/** Those that are projects, by name: without the pages in none. */
export const byName = (projects: ProjectStats[]): (ProjectStats & { project: string })[] =>
  projects
    .flatMap(({ project, ...stats }) => (project === null ? [] : [{ project, ...stats }]))
    .sort((a, b) => a.project.localeCompare(b.project));

/** The labels in use, with how many pages have them, the most used first. */
export async function listLabels({ db, actor }: Reader, project?: string | null) {
  const rows = await all<{ label: string; count: number }>(
    db,
    sql`select l.label, count(*) as count from labels l join artifacts a on a.id = l.artifact_id
      where a.deleted_at is null and ${inProject(project)} and ${visibleTo(actor)} group by l.label`,
  );
  return rows.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/**
 * A project's front page: the label that marks it. The first top-level page of a project with
 * this label is where the project starts; new pages go under it unless told otherwise.
 */
export const HOME_LABEL = "home";

export interface HomePage {
  id: string;
  title: string;
  project: string;
}

const HOMES = sql`select a.id, a.title, a.project from artifacts a
  join labels l on l.artifact_id = a.id and l.label = ${HOME_LABEL}
  where a.deleted_at is null and a.parent is null`;

/** The front pages by project. */
export async function homePages({ db, actor }: Reader): Promise<Map<string, HomePage>> {
  const rows = await all<HomePage>(
    db,
    sql`${HOMES} and a.project is not null and ${visibleTo(actor)} order by a.project, a.position, a.created_at`,
  );
  const homes = new Map<string, HomePage>();
  for (const row of rows) if (!homes.has(row.project)) homes.set(row.project, row);
  return homes;
}

/** The front page of a project, also for those who do not see it: new pages go there by themselves. */
export const homeQuery = (project: string): Sql =>
  sql`${HOMES} and a.project = ${project} order by a.position, a.created_at limit 1`;

export async function homeOf(db: D1Database, project: string | null | undefined): Promise<HomePage | undefined> {
  return project ? first<HomePage>(db, homeQuery(project)) : undefined;
}

export const listTrash = (db: D1Database): Promise<ArtifactRow[]> =>
  all<ArtifactRow>(db, sql`select * from artifacts where deleted_at is not null order by deleted_at desc`);
