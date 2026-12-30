/**
 * How the owner wants pages to look and read, in their own words: Markdown pages labeled
 * "design-instructions". One without a project is for every page, one in a project for that
 * project's pages. Agents get them before they write a page (GET /api/v1/design) and follow them
 * before the skill that comes with the CLI, so they are the owner's alone (owners.ts).
 */

import { DESIGN_LABEL } from "@codesk/shared";
import { sql } from "../core/sql.ts";
import { inLanguages } from "../ui/lang.ts";
import { type OwnersPage, ownersPages } from "./owners.ts";
import type { Template } from "./templates.ts";

/** Of a page's text, agents get this much. */
export const MAX_DESIGN_CHARS = 10_000;

/** The pages with the owner's instructions: those that count for a project (null: a page without one), or all. */
export const designPages = (db: D1Database, scope?: { project: string | null }): Promise<OwnersPage[]> =>
  ownersPages(db, DESIGN_LABEL, {
    which: scope && sql`(a.project is null or a.project is ${scope.project})`,
    order: sql`a.project is not null, a.project, a.position, a.title`,
  });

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
