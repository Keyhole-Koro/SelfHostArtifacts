/**
 * What one person may not see, for the lists that do not leave it out by themselves. To do: they all get their condition
 * from access.ts, and this goes.
 */
import type { Viewer } from "../core/app.ts";
import { hiddenProjects } from "../projects/spaces.ts";

type Who = Pick<Viewer, "userId" | "role">;

// The "+" keeps SQLite to the index on parent, as in setProject (pages/store.ts).
/** Pages hidden from a person by a view restriction on them or above them. */
const HIDDEN = `with recursive hidden(id) as (
  select a.id from artifacts a where a.deleted_at is null and a.restriction = 'view'
    and not exists (select 1 from page_access p where p.artifact_id = a.id and p.user_id = ?)
  union
  select c.id from artifacts c join hidden h on c.parent = h.id where +c.deleted_at is null
) select h.id, a.project from hidden h join artifacts a on a.id = h.id`;

/** What one person may see. */
export interface Access {
  hiddenProjects: Set<string>;
  hiddenPages: Set<string>;
  /** Of the hidden pages, how many each project has (null: those without one). */
  hiddenPerProject: Map<string | null, number>;
  sees(page: { id: string; project: string | null }): boolean;
}

const OPEN: Access = {
  hiddenProjects: new Set(),
  hiddenPages: new Set(),
  hiddenPerProject: new Map(),
  sees: () => true,
};

export async function accessFor(db: D1Database, who: Who): Promise<Access> {
  if (who.role === "root") return OPEN;
  const projects = await hiddenProjects(db, who);
  const hiddenPages = new Set<string>();
  const hiddenPerProject = new Map<string | null, number>();
  if (
    await db
      .prepare("select 1 as x from artifacts where restriction is not null and deleted_at is null limit 1")
      .first()
  ) {
    const { results } = await db.prepare(HIDDEN).bind(who.userId).all<{ id: string; project: string | null }>();
    for (const r of results) {
      hiddenPages.add(r.id);
      hiddenPerProject.set(r.project, (hiddenPerProject.get(r.project) ?? 0) + 1);
    }
  }
  return {
    hiddenProjects: projects,
    hiddenPages,
    hiddenPerProject,
    sees: (p) => (!p.project || !projects.has(p.project)) && !hiddenPages.has(p.id),
  };
}
