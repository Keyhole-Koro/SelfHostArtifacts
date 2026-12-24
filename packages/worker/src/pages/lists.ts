import type { ProjectCount } from "@artifact/shared";
import type { ArtifactRow } from "./store.ts";
import type { TreeRow } from "./tree.ts";

export interface ArtifactWithVersion extends ArtifactRow {
  allow_connect: string[];
}

/**
 * Newest first. `project` narrows the list: a name for that project, null for pages without
 * one, undefined for all pages.
 */
export async function listArtifacts(
  db: D1Database,
  limit: number,
  project?: string | null,
  label?: string,
): Promise<ArtifactWithVersion[]> {
  const where = project === undefined ? "" : project === null ? "and a.project is null" : "and a.project = ?";
  const labeled = label ? "and a.id in (select artifact_id from labels where label = ?)" : "";
  const { results } = await db
    .prepare(
      `select a.*, v.allow_connect from artifacts a
       join versions v on v.artifact_id = a.id and v.version = a.current_version
       where a.deleted_at is null ${where} ${labeled} order by a.updated_at desc limit ?`,
    )
    .bind(...(typeof project === "string" ? [project] : []), ...(label ? [label] : []), limit)
    .all<ArtifactRow & { allow_connect: string | null }>();
  return results.map((r) => ({
    ...r,
    allow_connect: r.allow_connect ? (JSON.parse(r.allow_connect) as string[]) : [],
  }));
}

/** Projects with how many pages each, the most recently updated first; pages without a project count as null. */
export async function listProjects(db: D1Database): Promise<ProjectCount[]> {
  const { results } = await db
    .prepare(
      `select project, count(*) as count from artifacts where deleted_at is null
       group by project order by max(updated_at) desc`,
    )
    .all<ProjectCount>();
  return results;
}

/** A project with its page count and its last change. */
export interface ProjectStats {
  project: string | null;
  count: number;
  updated_at: string;
}

/** Every project (null: the pages without one) with how many pages it has and when one last changed. */
export async function listProjectStats(db: D1Database): Promise<ProjectStats[]> {
  const { results } = await db
    .prepare(
      `select project, count(*) as count, max(updated_at) as updated_at from artifacts where deleted_at is null group by project`,
    )
    .all<ProjectStats>();
  return results;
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

/** The front page of each project that has one (see HOME_LABEL), skipping the pages in `hidden`. */
export async function homePages(db: D1Database, hidden: Set<string> = new Set()): Promise<Map<string, HomePage>> {
  const { results } = await db
    .prepare(
      `select a.id, a.title, a.project from artifacts a join labels l on l.artifact_id = a.id and l.label = ?
       where a.deleted_at is null and a.project is not null and a.parent is null order by a.project, a.position, a.created_at`,
    )
    .bind(HOME_LABEL)
    .all<HomePage>();
  const out = new Map<string, HomePage>();
  for (const r of results) if (!hidden.has(r.id) && !out.has(r.project)) out.set(r.project, r);
  return out;
}

/** One project's front page, if it has one. */
export async function homeOf(db: D1Database, project: string | null | undefined): Promise<HomePage | undefined> {
  if (!project) return undefined;
  const row = await db
    .prepare(
      `select a.id, a.title, a.project from artifacts a join labels l on l.artifact_id = a.id and l.label = ?
       where a.deleted_at is null and a.project = ? and a.parent is null order by a.position, a.created_at limit 1`,
    )
    .bind(HOME_LABEL, project)
    .first<HomePage>();
  return row ?? undefined;
}

export async function listTrash(db: D1Database): Promise<ArtifactRow[]> {
  const { results } = await db
    .prepare("select * from artifacts where deleted_at is not null order by deleted_at desc")
    .all<ArtifactRow>();
  return results;
}

/** Artifacts whose current version may connect to other hosts. */
export async function listConnecting(db: D1Database): Promise<ArtifactWithVersion[]> {
  return (await listArtifacts(db, 1000)).filter((a) => a.allow_connect.length > 0);
}

/** Every page in a project (null: the pages without one), for building its tree. */
export async function listProjectPages(db: D1Database, project: string | null): Promise<TreeRow[]> {
  const { results } = await db
    .prepare(
      `select id, title, parent, position, current_version, updated_at, restriction, description from artifacts
       where deleted_at is null and project is ? order by position, title`,
    )
    .bind(project)
    .all<TreeRow>();
  return results;
}
