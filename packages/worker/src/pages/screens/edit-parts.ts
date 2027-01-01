/**
 * What is around all that somebody writes in: the form, which can be sent as it is, the tools above, and what there is to
 * say below. The scripts of the editors put what they draw into it (../editor/).
 */
import type { Queries, SomeAnswers } from "../../core/sql.ts";
import { attributes, type Html, html, type Piece } from "../../ui/html.ts";
import { type Icon, icon } from "../../ui/icons.ts";
import type { Screen } from "../../ui/screen.ts";
import type { PageRecord, VersionRow } from "../store.ts";
import { draftName } from "./page-shown.ts";

/** What stands there in place of what the page has: what somebody has sent, which could not be put into it. */
export interface Again {
  title: string;
  text: string;
  /** What they have to do about it. */
  says: string;
}

/** The two ways to write: what each asks the database, and how it draws the answers. */
export interface Writing<Rows extends unknown[] = unknown[]> {
  queries: Queries<Rows>;
  draw(screen: Screen, answers: SomeAnswers<Rows>): Html;
}

export type About = Parameters<typeof attributes>[0];

interface Editor {
  page: Pick<PageRecord, "id" | "title">;
  version: Pick<VersionRow, "version">;
  /** What one writes in, which has a script of its own, and what that has to know. */
  writes: "text" | "code";
  about: About;
  tools: Html;
  /** Without a script, and until it has come, one writes in a field. */
  field: { name: string; label: string; text: string; more?: About };
  /** What else is sent with it. */
  sent?: Record<string, string>;
  again?: Again | undefined;
}

export function editForm(screen: Screen, editor: Editor): Html {
  const { page, version, writes, about, tools, field, sent, again } = editor;
  const { viewer } = screen;
  const hidden = { csrf: viewer.csrf, base_version: version.version, title_was: page.title, ...sent };
  const place = attributes({
    "data-own": true,
    "data-writes": writes,
    "data-page": page.id,
    "data-title": page.title,
    "data-version": version.version,
    "data-name": draftName(viewer, page.id),
    ...about,
  });
  // The browser takes the first line break of a field as none of its text.
  return html`<form class="editor" id="edit" method="post" action="/a/${page.id}/edit">${Object.entries(hidden).map(
    ([name, value]) => html`<input type="hidden" name="${name}" value="${value}">`,
  )}${tools}<div class="written"${place}></div><textarea class="late" name="${field.name}" aria-label="${field.label}"${attributes(field.more ?? {})}>
${field.text}</textarea><div class="strip" role="status" data-own>${again && html`<p>${again.says}</p>`}</div></form>`;
}

// --- The tools, in one line. Some of them open a card (../editor/tool-line.browser.ts) ---

export const toolLine = (says: string, all: Piece): Html =>
  html`<div class="tools" role="toolbar" aria-label="${says}">${all}</div>`;

export const RULE = html`<hr>`;

/** An icon says nothing by itself. The keys are those of most computers, and the script knows when it is a Mac. */
export const named = (says: string, keys?: string): Piece =>
  attributes({ "aria-label": says, title: keys ? `${says} (${keys})` : says });

export const tool = (does: string, sign: Icon, says: string, keys?: string): Html =>
  html`<button type="button" class="tool" data-does="${does}"${named(says, keys)}>${icon(sign, 20)}</button>`;

export const card = (name: string, summary: Html, inner: Piece): Html =>
  html`<details class="menu" data-menu data-card="${name}">${summary}<div class="pop">${inner}</div></details>`;
