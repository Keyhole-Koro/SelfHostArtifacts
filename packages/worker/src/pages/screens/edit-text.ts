/** The text of a page in Markdown, to write in it, and the tools for that. What they do is in ../editor/. */
import { visibleTo } from "../../access/access.ts";
import { PICTURE_TYPES } from "../../core/pictures.ts";
import { Refusal } from "../../core/refusal.ts";
import { among, sql } from "../../core/sql.ts";
import { personOf, type Work } from "../../core/work.ts";
import type { AnyRows } from "../../fronts/blocks/index.ts";
import { mintContentToken } from "../../render/content.ts";
import { includedId, macrosIn } from "../../render/macros.ts";
import { attributes, type Html, html, type Piece } from "../../ui/html.ts";
import { type Icon, icon } from "../../ui/icons.ts";
import type { Screen } from "../../ui/screen.ts";
import { readText } from "../blobs.ts";
import { hasWideEnds } from "../editor/line-ends.ts";
import type { DeedName } from "../editor/text/commands.ts";
import { folderOf } from "../editor/text/picture-paths.ts";
import { EDIT_WORDS } from "../editor/words.ts";
import { labelsQuery } from "../lists.ts";
import type { ArtifactRow, VersionRow } from "../store.ts";
import { draftName } from "./page-shown.ts";

/** How many labels there are to choose from. */
const MOST_LABELS = 40;

/** What stands there in place of the page: what somebody has sent, which could not be put into it. */
export interface Again {
  title: string;
  markdown: string;
  /** What they have to do about it. */
  says: string;
}

export async function textEditor(work: Work, page: ArtifactRow, version: VersionRow, again?: Again) {
  const { id, title } = page;
  const reader = personOf(work.actor) ?? undefined;
  const [now, { token }] = await Promise.all([
    readText(work.blobs, version.files[version.entry]!),
    mintContentToken(work.env.CONTENT_TOKEN_SECRET, id, version.version, undefined, reader),
  ]);
  // To write over a text that could not be read would lose it.
  if (now === undefined) throw new Refusal(410, "text_gone", "The text of this page could not be read.");
  const text = again?.markdown ?? now;
  const included = macrosIn(text).flatMap(({ name, arg }) => (name === "include" && includedId(arg)) || []);
  return {
    queries: [
      sql`select a.id, a.title from artifacts a
        where a.id in ${among(included)} and +a.deleted_at is null and ${visibleTo(work.actor)}`,
      labelsQuery(work),
    ],
    draw(screen: Screen, [titles = [], labels = []]: readonly (AnyRows | undefined)[]): Html {
      const t = EDIT_WORDS[screen.lang];
      const known = (titles as { id: string; title: string }[]).map((one) => [one.id, one.title]);
      const about = attributes({
        "data-own": true,
        "data-page": id,
        "data-title": title,
        "data-version": version.version,
        "data-name": draftName(screen.viewer, id),
        // The folder that the text is in: there are its pictures, for whoever writes in it and for a while.
        "data-files": `/c/${token}/${encodeURI(folderOf(version.entry))}`,
        "data-titles": JSON.stringify(Object.fromEntries(known)),
        "data-wide-ends": hasWideEnds(now),
      });
      const hidden = { csrf: screen.viewer.csrf, base_version: version.version, title_was: title };
      // The browser takes the first line break of a field as none of its text.
      return html`<form class="editor" id="edit" method="post" action="/a/${id}/edit">${Object.entries(hidden).map(
        ([name, value]) => html`<input type="hidden" name="${name}" value="${value}">`,
      )}${tools(t, (labels as { label: string }[]).slice(0, MOST_LABELS))}<div class="written"${about}></div><textarea class="late" name="markdown" aria-label="${t.asField}">
${text}</textarea><div class="strip" role="status" data-own>${again && html`<p>${again.says}</p>`}</div></form>`;
    },
  };
}

// --- The tools, in one line. Some of them open a card (../editor/tools.browser.ts) ---

type Words = (typeof EDIT_WORDS)["en"];
type About = Parameters<typeof attributes>[0];

const RULE = html`<hr>`;

function tools(t: Words, labels: readonly { label: string }[]): Html {
  const tool = (does: keyof Words["deeds"], sign: Icon, keys?: string) =>
    html`<button type="button" class="tool" data-does="${does}"${named(t.deeds[does], keys)}>${icon(sign, 20)}</button>`;
  const all: Piece[] = [
    kinds(t),
    RULE,
    tool("strong", "bold", "Ctrl+B"),
    tool("em", "italic", "Ctrl+I"),
    tool("strike", "strike"),
    tool("code", "code", "Ctrl+E"),
    RULE,
    tool("bullets", "list"),
    tool("numbers", "numbers"),
    tool("tasks", "issues"),
    RULE,
    links(t),
    things(t, labels),
    RULE,
    tool("undo", "undo", "Ctrl+Z"),
    tool("redo", "redo", "Ctrl+Y"),
    html`<button type="button" class="tool text" data-markdown aria-pressed="false">${t.asMarkdown}</button>`,
  ];
  return html`<div class="tools" role="toolbar" aria-label="${t.tools}">${all}</div>`;
}

/** An icon says nothing by itself. The keys are those of most computers, and the script knows when it is a Mac. */
const named = (says: string, keys?: string): Piece =>
  attributes({ "aria-label": says, title: keys ? `${says} (${keys})` : says });

const card = (name: string, summary: Html, inner: Piece): Html =>
  html`<details class="menu" data-menu data-card="${name}">${summary}<div class="pop">${inner}</div></details>`;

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
