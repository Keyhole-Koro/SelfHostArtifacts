import { item, items, select } from "../../ui/forms.ts";
import { type Html, html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { form as formOf, time, title } from "../../ui/parts.ts";
import type { Screen } from "../../ui/screen.ts";
import { DESIGN_TEMPLATE, type DesignPage } from "../design.ts";
import { PAGE_SETTINGS_WORDS } from "../settings-words.ts";

/** The pages with the owner's instructions: what each is for, and why one is not used. */
export function designPagesOf(screen: Screen, pages: readonly DesignPage[]): Piece {
  const t = PAGE_SETTINGS_WORDS[screen.lang].design;
  return items(
    pages.map(({ id, title: called, project, version, updated_at, unused, by }) =>
      item({
        sign: icon("page", 18),
        title: html`<a href="/a/${id}">${title(called)}</a>${unused && html` <span class="tag">${t.unused}</span>`}`,
        under: [
          project ?? t.everyPage,
          unused === "format"
            ? t.notMarkdown
            : unused === "author"
              ? t.notYours(by!)
              : html`${t.saved(version)} ${time(updated_at, screen.clock)}`,
        ],
        acts: html`<a class="btn flat" href="/a/${id}/edit">${t.edit}<span class="unseen"> ${called}</span></a>`,
      }),
    ),
    t.none,
  );
}

/** Begins such a page, for all pages (null) or those of a project. */
export function writeDesign(screen: Screen, projects: readonly (string | null)[]): Html | null {
  const t = PAGE_SETTINGS_WORDS[screen.lang].design;
  const [first, ...more] = projects;
  if (first === undefined) return null;
  const { id, name } = DESIGN_TEMPLATE[screen.lang];
  const values = { template: id, title: name, parent: "-" };
  if (!more.length) {
    const button = html`<button class="btn">${icon("plus", 18)}${t.writeFor(first)}</button>`;
    return formOf(screen, "/new", { ...values, project: first ?? "" }, button);
  }
  const options = projects.map((project) => ({ value: project ?? "", says: project ?? t.everyPage }));
  const pick = select({ name: "project", options, more: { "aria-label": t.forWhich } });
  return formOf(screen, "/new", values, html`<div class="inline">${pick}<button class="btn">${t.write}</button></div>`);
}
