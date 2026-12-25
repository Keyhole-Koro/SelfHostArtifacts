/**
 * What other areas still ask for by an older name. To do: they take it from projects.ts and store.ts, with the `Reader`
 * that they have, and this goes.
 */
import type { Viewer } from "../core/app.ts";
import { all, sql, statement } from "../core/sql.ts";
import type { Reader } from "../core/work.ts";
import { changeableProjects, mayChangeProject, maySeeProject } from "./projects.ts";
import { ensureProject } from "./store.ts";

export { projectNamed, spellingStays } from "./projects.ts";
export { peopleWhoCanSee } from "./store.ts";

type Who = Pick<Viewer, "role" | "userId">;

const readerFor = (db: D1Database, { userId, role }: Who): Reader => ({
  db,
  actor: { type: "user", id: userId, name: "", role },
});

export const ensureSpace = (db: D1Database, name: string, now?: string): D1PreparedStatement =>
  statement(db, ensureProject(name, now));

export const canSeeProject = (db: D1Database, viewer: Who, project: string | null): Promise<boolean> =>
  maySeeProject(readerFor(db, viewer), project);

export const canEditProject = (db: D1Database, viewer: Who, project: string | null): Promise<boolean> =>
  mayChangeProject(readerFor(db, viewer), project);

export const editableProjects = (db: D1Database, viewer: Who, projects: string[]): Promise<Set<string>> =>
  changeableProjects(readerFor(db, viewer), projects);

/** The members-only projects that `viewer` is no member of. To do: only the issues ask, and `projectVisibleTo` does it. */
export async function hiddenProjects(db: D1Database, viewer: Who): Promise<Set<string>> {
  if (viewer.role === "root") return new Set();
  const rows = await all<{ name: string }>(
    db,
    sql`select s.name from spaces s where s.access = 'members'
      and not exists (select 1 from space_members m where m.space = s.name and m.user_id = ${viewer.userId})`,
  );
  return new Set(rows.map((row) => row.name));
}
