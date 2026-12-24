/**
 * How the owner wants pages to look and read, in their own words: Markdown pages labeled
 * "design-instructions". One without a project is for every page, one in a project for that
 * project's pages. Agents get them before they write a page (GET /api/v1/design) and follow them
 * before the skill that comes with the CLI, so they are the owner's alone: nobody else gives a page
 * that label or changes a page that has it (canEditPage), and a page that someone else saved last
 * is left out.
 */

import type { VersionFile } from "@artifact/shared";
import { DESIGN_LABEL } from "@artifact/shared";
import { BROWSER_DEVICE_PREFIX } from "./db/artifacts.ts";
import type { Template } from "./templates.ts";

/** Of a page's text, agents get this much. */
export const MAX_DESIGN_CHARS = 10_000;

export interface DesignPage {
  id: string;
  title: string;
  /** null: it is for every page. */
  project: string | null;
  version: number;
  updated_at: string;
  file: VersionFile;
  /** Why agents do not get it: it is not in Markdown, or someone else (`by`) saved it last. */
  unused?: "format" | "author";
  by?: string;
}

/** The pages with the owner's instructions: those that count for a project (null: a page without one), or all. */
export async function designPages(db: D1Database, scope?: { project: string | null }): Promise<DesignPage[]> {
  const { results } = await db
    .prepare(
      `select a.id, a.title, a.project, a.updated_at, v.version, v.entry, v.files, v.created_by, u.role, coalesce(u.name, d.name) as name
       from labels l join artifacts a on a.id = l.artifact_id
       join versions v on v.artifact_id = a.id and v.version = a.current_version
       left join devices d on d.id = v.created_by left join users u on u.id = d.user_id
       where l.label = ? and a.deleted_at is null ${scope ? "and (a.project is null or a.project is ?)" : ""}
       order by a.project is not null, a.project, a.position, a.title`,
    )
    .bind(DESIGN_LABEL, ...(scope ? [scope.project] : []))
    .all<{
      id: string;
      title: string;
      project: string | null;
      updated_at: string;
      version: number;
      entry: string;
      files: string;
      created_by: string;
      role: string | null;
      name: string | null;
    }>();
  return results.map((r) => {
    // Only the owner lets a computer publish, so what an agent saved is the owner's.
    const others = r.created_by.startsWith(BROWSER_DEVICE_PREFIX) && r.role !== "root";
    return {
      id: r.id,
      title: r.title,
      project: r.project,
      version: r.version,
      updated_at: r.updated_at,
      file: (JSON.parse(r.files) as Record<string, VersionFile>)[r.entry]!,
      ...(others
        ? { unused: "author" as const, by: (r.name ?? "Someone").replace(/ \(browser\)$/, "") }
        : r.entry.endsWith(".md")
          ? {}
          : { unused: "format" as const }),
    };
  });
}

/** What the owner starts from when they write some (Settings, or a project's settings). */
export const DESIGN_TEMPLATE: Template = {
  id: "design",
  name: "Design instructions",
  labels: [DESIGN_LABEL],
  body: (t) =>
    `# ${t}\n\nHow pages should look and read, for the agents that make them: for example the language and tone, colours and fonts, how much fits on a screen, when to draw a figure, what to leave out.\n\n## Words\n\n- \n\n## Look\n\n- \n\n## Never\n\n- \n`,
};
