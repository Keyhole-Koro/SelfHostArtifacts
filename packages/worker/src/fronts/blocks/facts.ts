import type { Fact, FrontBlock } from "@rolltop/shared";
import { type Sql, sql } from "../../core/sql.ts";
import { type Html, html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import type { Lang } from "../../ui/lang.ts";
import { bar, time } from "../../ui/parts.ts";
import type { Screen } from "../../ui/screen.ts";
import { column, columns, countOf, KINDS, type Look, rowsOf } from "../kinds.ts";
import { nameOfRows } from "../row-names.ts";
import { type Draw, goneIn, listAddress, type Scene } from "../scene.ts";
import { FRONT_WORDS } from "../words.ts";

export type FactsBlock = Extract<FrontBlock, { show: "facts" }>;

/** One row, with a column for each fact in its place: "0", "1", … A text or a link has null in it. */
export type FactsRow = Record<string, string | number | null>;

export const factsQuery = ({ items }: FactsBlock, look: Look): Sql<FactsRow> =>
  sql`select ${columns(items.map((fact, i) => column(factValue(fact, look), String(i))))}`;

/** How many there are, as a number; how many of them are done, as JSON `[done, all]`; when one changed last, as a time. */
function factValue({ of, take, where }: Fact, look: Look): Sql {
  if (!of || !take) return sql`null`;
  if (take === "count") return countOf(of, look, where);
  const { from, value } = KINDS[of];
  const rows = sql`from ${from} where ${rowsOf(of, look, where, { closed: true })}`;
  if (take === "last") return sql`(select max(${value(look.reader)["updated"]!}) ${rows})`;
  return sql`(select json_array(count(*) filter (where i.state = 'done'), count(*)) ${rows} and i.state <> 'canceled')`;
}

/** On a line of its own in the header and the footer, in the centre as large numbers, at a side as a small table. */
export const drawFacts: Draw<FactsBlock, FactsRow[]> = ({ items }, [row = {}], scene) => {
  const facts = items.map((fact, i) => ({ fact: orGone(fact, scene), value: row[String(i)] ?? null }));
  if (scene.region === "header" || scene.region === "footer")
    return facts.map(({ fact, value }) => drawFact(fact, value, scene));
  const large = scene.region === "centre";
  return html`<dl class="${large ? "numbers" : "props"}">${facts.map(
    ({ fact, value }) =>
      html`<div><dt>${labelOf(fact, scene.screen.lang)}</dt><dd>${fact.link ? out(fact) : says(fact, value, scene.screen, large)}</dd></div>`,
  )}</dl>`;
};

/** What a fact counts can be gone: then it says that, instead of a number. */
function orGone(fact: Fact, scene: Scene): Fact {
  const { lang } = scene.screen;
  const gone = goneIn(scene, fact.where);
  return gone.length ? { label: labelOf(fact, lang), text: FRONT_WORDS[lang].gone(gone) } : fact;
}

export const labelOf = ({ label, of, where, link }: Fact, lang: Lang): string =>
  label ?? (of ? nameOfRows(lang, of, where) : link ? new URL(link).host : "");

/** A fact in a line. A number leads to what it counts. */
function drawFact(fact: Fact, value: FactsRow[string] | null, scene: Scene): Piece {
  if (fact.link) return out(fact);
  const label = labelOf(fact, scene.screen.lang);
  const inner = html`${label ? html`<span>${label}</span>` : null}${fact.take === "done" ? barOf(value) : null}<b>${says(fact, value, scene.screen, false)}</b>`;
  const leads = fact.of && fact.take !== "last" && listAddress(scene.look, fact.of, fact.where);
  return leads ? html`<a class="fact" href="${leads}">${inner}</a>` : html`<span class="fact">${inner}</span>`;
}

export function says({ text, take }: Fact, value: FactsRow[string] | null, screen: Screen, large: boolean): Piece {
  if (text) return text;
  if (take === "count") return Number(value ?? 0);
  if (value === null || value === undefined) return "–";
  if (take === "last") return time(String(value), screen.clock);
  const [done, all] = JSON.parse(String(value)) as [number, number];
  return large ? html`${done}<small>/${all}</small>` : FRONT_WORDS[screen.lang].doneOf(done, all);
}

/** How far it is, as a bar: `[done, all]` as JSON. */
export const barOf = (value: FactsRow[string] | null): Piece =>
  bar(...(JSON.parse(String(value ?? "[0,0]")) as [number, number]));

/** A link out of this site. It says where it leads to whoever points at it. */
const out = ({ link, label }: Fact): Html =>
  html`<a class="fact" href="${link}" title="${link}" target="_blank" rel="noopener noreferrer">${label ?? new URL(link!).host}${icon("out", 15)}</a>`;
