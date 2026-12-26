/** The text of a page in Markdown, to write in it, and the tools for that. What they do is in ../editor/. */
import { visibleTo } from "../../access/access.ts";
import { PICTURE_TYPES } from "../../core/pictures.ts";
import { Refusal } from "../../core/refusal.ts";
import { among, sql } from "../../core/sql.ts";
import { personOf, type Work } from "../../core/work.ts";
import type { AnyRows } from "../../fronts/blocks/index.ts";
import { mintContentToken } from "../../render/content.ts";
import { folderOf } from "../../render/links.ts";
import { includedId, macrosIn } from "../../render/macros.ts";
import { attributes, type Html, html, type Piece } from "../../ui/html.ts";
import { type Icon, icon } from "../../ui/icons.ts";
import type { Screen } from "../../ui/screen.ts";
import { readToChange } from "../blobs.ts";
import { hasWideEnds } from "../editor/line-ends.ts";
import type { DeedName } from "../editor/text/commands.ts";
import { EDIT_WORDS } from "../editor/words.ts";
import { labelsQuery } from "../lists.ts";
import type { ArtifactRow, VersionRow } from "../store.ts";
import { type About, type Again, card, editForm, named, RULE, tool, toolLine } from "./edit-parts.ts";

/** How many labels there are to choose from. */
const MOST_LABELS = 40;

export async function textEditor(work: Work, page: ArtifactRow, version: VersionRow, again?: Again) {
  const reader = personOf(work.actor) ?? undefined;
  const [now, { token }] = await Promise.all([
    readToChange(work.blobs, version.files[version.entry]!),
    mintContentToken(work.env.CONTENT_TOKEN_SECRET, page.id, version.version, undefined, reader),
  ]);
  const text = again?.text ?? (now ?? "").replace(/^\ufeff/, "");
  const included = macrosIn(text).flatMap(({ name, arg }) => (name === "include" && includedId(arg)) || []);
  return {
    queries: [
      sql`select a.id, a.title from artifacts a
        where a.id in ${among(included)} and +a.deleted_at is null and ${visibleTo(work.actor)}`,
      labelsQuery(work),
    ],
    draw(screen: Screen, [titles = [], labels = []]: readonly (AnyRows | undefined)[]): Html {
      // To write over a text that could not be read would lose it.
      if (now === undefined) throw new Refusal(410, "text_gone", "The text of this page could not be read.");
      const t = EDIT_WORDS[screen.lang];
      const known = (titles as { id: string; title: string }[]).map((one) => [one.id, one.title]);
      return editForm(screen, {
        page,
        version,
        writes: "text",
        about: {
          // The folder that the text is in: there are its pictures, for whoever writes in it and for a while.
          "data-files": `/c/${token}/${encodeURI(folderOf(version.entry))}`,
          "data-titles": JSON.stringify(Object.fromEntries(known)),
          "data-wide-ends": hasWideEnds(now),
        },
        tools: tools(t, (labels as { label: string }[]).slice(0, MOST_LABELS)),
        field: { name: "markdown", label: t.asField, text },
        again,
      });
    },
  };
}

type Words = (typeof EDIT_WORDS)["en"];

function tools(t: Words, labels: readonly { label: string }[]): Html {
  const of = (does: keyof Words["deeds"], sign: Icon, keys?: string) => tool(does, sign, t.deeds[does], keys);
  const all: Piece[] = [
    kinds(t),
    RULE,
    of("strong", "bold", "Ctrl+B"),
    of("em", "italic", "Ctrl+I"),
    of("strike", "strike"),
    of("code", "code", "Ctrl+E"),
    RULE,
    of("bullets", "list"),
    of("numbers", "numbers"),
    of("tasks", "issues"),
    RULE,
    links(t),
    things(t, labels),
    RULE,
    of("undo", "undo", "Ctrl+Z"),
    of("redo", "redo", "Ctrl+Y"),
    html`<button type="button" class="tool text" data-markdown aria-pressed="false">${t.asMarkdown}</button>`,
  ];
  return toolLine(t.tools, all);
}

const line = (says: string, about: About, sign?: Icon, back = false): Html =>
  html`<button type="button" class="row${back && " back"}"${attributes(about)}>${sign && html`<span class="ic">${icon(sign, 18)}</span>`}<span class="t">${says}</span></button>`;
const deed = (does: DeedName, says: string, sign?: Icon): Html => line(says, { "data-does": does }, sign);

/** A line to write in. It is no part of what is saved. */
const field = (id: string, says: string, about: About = {}): Html =>
  html`<div class="field"><label for="${id}">${says}</label><input id="${id}"${attributes({ autocomplete: "off", ...about })}></div>`;

/** One that offers pages by their titles, in a list under it. */
const finder = (id: string, says: string): Html =>
  html`${field(id, says, {
    role: "combobox",
    "aria-expanded": "false",
    "aria-controls": `${id}-those`,
    "aria-autocomplete": "list",
    spellcheck: "false",
  })}<ul class="those" id="${id}-those" role="listbox" aria-label="${says}" data-own></ul>`;

/** What one is in, and what that can become. */
function kinds(t: Words): Html {
  const { kinds: called, deeds } = t;
  const section = (kind: string, inner: Piece) => html`<section data-for="${kind}" hidden>${inner}</section>`;
  const all = (...those: (DeedName & keyof Words["deeds"])[]) => those.map((does) => deed(does, deeds[does]));
  const pairs = (...rows: Html[]) => html`<div class="pairs">${rows}</div>`;
  const aligned = (["left", "center", "right"] as const).map(
    (to) => html`<button type="button" data-does="${to}"${named(deeds[to])}>${icon(`to-${to}`, 18)}</button>`,
  );
  const remove = line(t.remove, { "data-remove": true }, "bin");
  return card("kinds", html`<summary class="tool text"><span>${called.text}</span>${icon("down", 16)}</summary>`, [
    section(
      "text",
      (["text", "h1", "h2", "h3", "quote", "pre"] as const).map((does) => deed(does, called[does])),
    ),
    section("table", [
      pairs(...all("row-before", "row-after", "column-before", "column-after")),
      html`<div class="seg">${aligned}</div>`,
      pairs(...all("row-gone", "column-gone")),
      ...all("table-gone"),
    ]),
    section("picture", [field("picture-words", t.pictureWords), remove]),
    section("field", [field("field-value", t.fieldValue), remove]),
    section("source", html`<p>${t.asWritten}</p>`),
    section("thing", remove),
  ]);
}

const links = (t: Words): Html =>
  card(
    "link",
    html`<summary class="tool"${named(t.link, "Ctrl+K")}>${icon("link", 20)}</summary>`,
    html`<div class="in-link" hidden><p></p><div class="buttons"><a class="btn" target="_blank" rel="noopener">${t.open}</a><button type="button" class="btn" data-does="unlink">${t.deeds.unlink}</button></div></div>${finder("link-to", t.linkTo)}`,
  );

/** What can be put in. Of some of it one has to say which: that is another step in the same card. */
function things(t: Words, labels: readonly { label: string }[]): Html {
  const { deeds } = t;
  const step = (name: string, says: string, inner: Piece) =>
    html`<section data-step="${name}" hidden>${line(says, { "data-to": "first" }, "back", true)}${inner}</section>`;
  const byLabel = labels.map(({ label }) => line(label, { "data-macro": `{{label ${label}}}` }));
  const first = [
    line(t.picture, { "data-pick": true }, "picture"),
    deed("table", deeds.table, "table"),
    deed("rule", deeds.rule, "minus"),
    deed("field", deeds.field, "field"),
    RULE,
    deed("toc", deeds.toc, "list"),
    deed("children", deeds.children, "page"),
    deed("recent", deeds.recent, "log"),
    line(`${t.labelled}…`, { "data-to": "label" }, "label"),
    line(`${t.include}…`, { "data-to": "include" }, "dock"),
  ];
  return card("things", html`<summary class="tool"${named(t.put)}>${icon("plus", 20)}</summary>`, [
    html`<section data-step="first">${first}</section>`,
    step("label", t.labelled, byLabel.length ? byLabel : html`<p>${t.noLabels}</p>`),
    step("include", t.include, finder("include-page", t.choosePage)),
    html`<input type="file" accept="${[...new Set(Object.values(PICTURE_TYPES))].join()}" multiple hidden>`,
  ]);
}
