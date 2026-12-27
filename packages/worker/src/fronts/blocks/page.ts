import type { FrontBlock } from "@rolltop/shared";
import { visibleTo } from "../../access/access.ts";
import { type Sql, sql } from "../../core/sql.ts";
import { HOME_LABEL } from "../../pages/lists.ts";
import { html } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { time, title } from "../../ui/parts.ts";
import type { Look } from "../kinds.ts";
import type { Draw } from "../scene.ts";
import { FRONT_WORDS } from "../words.ts";
import { allPages, type LeafRow, readOf } from "./tree.ts";

export type PageBlock = Extract<FrontBlock, { show: "page" }>;

/** The page itself; to go on where somebody stopped, all pages in their order. Of the newest one also when it came. */
export type PageRow = Pick<LeafRow, "id" | "title"> & Partial<LeafRow> & { created_at?: string };

export function pageQuery({ page }: PageBlock, look: Look): Sql<PageRow> {
  if (page === "stopped") return allPages(look);
  const theirs = sql`a.project = ${look.project} and a.deleted_at is null and ${visibleTo(look.reader.actor)}`;
  if (page === "newest")
    return sql`select a.id, a.title, a.created_at from artifacts a where ${theirs}
      order by a.created_at desc, a.updated_at desc limit 1`;
  if (page !== "home") return sql`select a.id, a.title from artifacts a where a.id = ${page} and ${theirs}`;
  const home = sql`exists (select 1 from labels l where l.artifact_id = a.id and l.label = ${HOME_LABEL}) and a.parent is null`;
  return sql`select a.id, a.title from artifacts a where ${theirs} order by not (${home}), a.updated_at desc limit 1`;
}

/**
 * The page that a block shows; none: there is no such page, or whoever looks does not see it. Where they stopped it is the
 * next one that they have not read, and when they have read all of them, simply the next. They begin with the home page.
 */
export function pageIn({ page }: PageBlock, rows: PageRow[]): PageRow | undefined {
  if (page !== "stopped") return rows[0];
  const last = rows.reduce((at, { read_at }, i) => ((read_at ?? "") > (rows[at]?.read_at ?? "") ? i : at), -1);
  if (last < 0) return rows.find(({ is_home }) => is_home) ?? rows[0];
  const ahead = [...rows.slice(last + 1), ...rows.slice(0, last + 1)];
  return ahead.find(({ read_at }) => !read_at) ?? ahead[0];
}

export const drawPage: Draw<PageBlock, PageRow[]> = (block, rows, { screen }) => {
  const t = FRONT_WORDS[screen.lang];
  const page = pageIn(block, rows);
  if (!page) return html`<p class="empty">${t.noPage}</p>`;
  const read = readOf(rows);
  return html`<h2 class="cover">${title(page.title)}</h2>${
    page.created_at && html`<p class="soft">${time(page.created_at, screen.clock)}</p>`
  }<p><a class="btn go" href="/a/${page.id}">${read > 0 && read < rows.length ? t.readOn : t.read}${icon("next", 18)}</a></p>`;
};
