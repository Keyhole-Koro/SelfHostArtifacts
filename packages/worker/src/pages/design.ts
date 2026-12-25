/**
 * How the owner wants pages to look and read, in their own words: Markdown pages labeled
 * "design-instructions". One without a project is for every page, one in a project for that
 * project's pages. Agents get them before they write a page (GET /api/v1/design) and follow them
 * before the skill that comes with the CLI, so they are the owner's alone: nobody else gives a page
 * that label or changes a page that has it (access/access.ts), and a page that someone else saved
 * last is left out.
 */

import { DESIGN_LABEL, type VersionFile } from "@artifact/shared";
import { all, sql } from "../core/sql.ts";
import { inLanguages } from "../ui/lang.ts";
import { isBrowser, nameOfPerson } from "./store.ts";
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
  const rows = await all<{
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
  }>(
    db,
    sql`select a.id, a.title, a.project, a.updated_at, v.version, v.entry, v.files, v.created_by, u.role,
        coalesce(u.name, d.name) as name
      from labels l join artifacts a on a.id = l.artifact_id
      join versions v on v.artifact_id = a.id and v.version = a.current_version
      left join devices d on d.id = v.created_by left join users u on u.id = d.user_id
      where l.label = ${DESIGN_LABEL} and a.deleted_at is null
        and ${scope ? sql`(a.project is null or a.project is ${scope.project})` : sql`true`}
      order by a.project is not null, a.project, a.position, a.title`,
  );
  return rows.map((r) => {
    // Only the owner lets a computer publish, so what an agent saved is the owner's.
    const others = isBrowser(r.created_by) && r.role !== "root";
    return {
      id: r.id,
      title: r.title,
      project: r.project,
      version: r.version,
      updated_at: r.updated_at,
      file: (JSON.parse(r.files) as Record<string, VersionFile>)[r.entry]!,
      ...(others
        ? { unused: "author" as const, by: nameOfPerson(r.name ?? "Someone") }
        : r.entry.endsWith(".md")
          ? {}
          : { unused: "format" as const }),
    };
  });
}

/** What the owner starts from when they write some (Settings, or a project's settings). */
export const DESIGN_TEMPLATE = inLanguages<Template>({
  en: {
    id: "design",
    name: "Design instructions",
    labels: [DESIGN_LABEL],
    body: (t) =>
      `# ${t}\n\nHow pages should look and read, for the agents that make them: for example the language and tone, colours and fonts, how much fits on a screen, when to draw a figure, what to leave out.\n\n## Words\n\n- \n\n## Look\n\n- \n\n## Never\n\n- \n`,
  },
  ja: {
    id: "design",
    name: "ページの書き方",
    labels: [DESIGN_LABEL],
    body: (t) =>
      `# ${t}\n\nページを作るエージェントへの指示です。たとえば、言葉と調子、色と書体、1画面に入れる量、図にするもの、書かないこと。\n\n## 言葉\n\n- \n\n## 見た目\n\n- \n\n## しないこと\n\n- \n`,
  },
});
