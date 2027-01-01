import { item, items, select } from "../../ui/forms.ts";
import { type Html, html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import { form as formOf, time, title } from "../../ui/parts.ts";
import type { Screen } from "../../ui/screen.ts";
import { DESIGN_TEMPLATE } from "../design.ts";
import type { KindsPage } from "../diagram-kinds.ts";
import type { OwnersPage } from "../owners.ts";
import { PAGE_SETTINGS_WORDS } from "../settings-words.ts";

/** The pages with the owner's instructions: what each is for, and why one is not used. */
export function designPagesOf(screen: Screen, pages: readonly OwnersPage[]): Piece {
  const t = PAGE_SETTINGS_WORDS[screen.lang].design;
  return items(
    pages.map((page) =>
      ownersPage(screen, page, {
        counts: page.project ?? t.everyPage,
        why: page.unused && t.why[page.unused](page.by!),
        acts: html`<a class="btn flat" href="/a/${page.id}/edit">${t.edit}<span class="unseen"> ${page.title}</span></a>`,
      }),
    ),
    t.none,
  );
}

/** The kinds of diagram that the site has besides those of every site: which each page brings, or why it does not. */
export function kindsOf(screen: Screen, pages: readonly KindsPage[]): Html {
  const t = PAGE_SETTINGS_WORDS[screen.lang].kinds;
  const lines = pages.map((page) =>
    ownersPage(screen, page, {
      counts: page.names.length > 0 && html`<code>${page.names.join(", ")}</code>`,
      why: page.unused && t.why[page.unused](page.by!),
    }),
  );
  return html`<section id="diagrams"><h3>${t.title}</h3><p>${title(t.about)}</p>${items(lines, t.none)}</section>`;
}

/** A page that counts for the whole site: for what, or why it does not. */
function ownersPage(
  { lang, clock }: Screen,
  { id, title: called, version, updated_at }: Omit<OwnersPage, "unused">,
  { counts, why, acts }: { counts: Piece; why: string | undefined; acts?: Piece },
): Html {
  const t = PAGE_SETTINGS_WORDS[lang];
  return item({
    sign: icon("page", 18),
    title: html`<a href="/a/${id}">${title(called)}</a>${why && html` <span class="tag">${t.unused}</span>`}`,
    under: [counts, why ?? html`${t.saved(version)} ${time(updated_at, clock)}`],
    acts,
  });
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
