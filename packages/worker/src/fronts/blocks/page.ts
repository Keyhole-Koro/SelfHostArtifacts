import type { FrontBlock } from "@artifact/shared";
import { visibleTo } from "../../access/access.ts";
import { type Sql, sql } from "../../core/sql.ts";
import { HOME_LABEL } from "../../pages/lists.ts";
import { html } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { title } from "../../ui/parts.ts";
import type { Look } from "../kinds.ts";
import type { Draw } from "../scene.ts";
import { FRONT_WORDS } from "../words.ts";

export type PageBlock = Extract<FrontBlock, { show: "page" }>;

/** No row: there is no such page, or whoever looks does not see it. */
export interface PageRow {
  id: string;
  title: string;
}

/** The page of its id; or the one that the reader read last; or the home page, and the newest where there is none. */
export function pageQuery({ page }: PageBlock, { project, reader }: Look): Sql {
  const me = reader.actor.type === "user" ? reader.actor.id : null;
  const theirs = sql`a.project = ${project} and a.deleted_at is null and ${visibleTo(reader.actor)}`;
  if (page !== "stopped" && page !== "home")
    return sql`select a.id, a.title from artifacts a where a.id = ${page} and ${theirs}`;
  const home = sql`exists (select 1 from labels l where l.artifact_id = a.id and l.label = ${HOME_LABEL}) and a.parent is null`;
  return sql`select a.id, a.title from artifacts a left join visits v on v.artifact_id = a.id and v.user_id = ${me}
    where ${theirs} order by ${page === "stopped" ? sql`v.at` : sql`null`} desc nulls last, not (${home}), a.updated_at desc limit 1`;
}

export const drawPage: Draw<PageBlock, PageRow[]> = (_block, [page], { screen }) => {
  const t = FRONT_WORDS[screen.lang];
  if (!page) return html`<p class="empty">${t.noPage}</p>`;
  return html`<h2 class="cover">${title(page.title)}</h2><p><a class="btn go" href="/a/${page.id}">${t.read}${icon("next", 18)}</a></p>`;
};
