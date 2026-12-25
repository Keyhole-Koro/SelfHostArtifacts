import type { Fact, Shape } from "@artifact/shared";
import { visibleTo } from "../access/access.ts";
import { type Sql, sql } from "../core/sql.ts";
import { type Html, html, type Piece } from "../ui/html.ts";
import type { Screen } from "../ui/screen.ts";
import { KIND_WORDS } from "../ui/words.ts";
import { barOf, type FactsBlock, type FactsRow, factsQuery, labelOf, says } from "./blocks/facts.ts";
import { isKnown } from "./check.ts";
import type { Look } from "./kinds.ts";
import { goneQuery } from "./milestones.ts";

/** What says most about a project at a glance: a number, or how far something is. */
export interface Face {
  query: Sql;
  draw(row: FactsRow | undefined, screen: Screen): Piece;
}

/** The first number in the header of its front. A front for reading has none there: it says how far the reader is. */
export function faceOf(shape: Shape, look: Look): Face {
  const facts = (shape.frame.header ?? []).flatMap((block) =>
    block.show === "facts" && isKnown(block) ? block.items : [],
  );
  const fact = facts.find(({ link }) => !link);
  if (!fact) return { query: readQuery(look), draw: drawRead };
  const block: FactsBlock = { id: "face", show: "facts", items: [fact] };
  return {
    query: sql`select *, exists (${goneQuery(look.project, block)}) as gone from (${factsQuery(block, look)})`,
    // There is no number for a milestone that is not there any more.
    draw: (row, screen) => !row?.["gone"] && drawFact(fact, row?.["0"] ?? null, screen),
  };
}

function drawFact(fact: Fact, value: string | number | null, screen: Screen): Html {
  const label = labelOf(fact, screen.lang);
  if (fact.take === "done") return face(barOf(value), html`${label} ${says(fact, value, screen, false)}`);
  return face(html`<b>${says(fact, value, screen, false)}</b>`, label);
}

const readQuery = ({ reader: { actor }, project }: Look): Sql =>
  sql`select json_array(count(v.at), count(*)) as "0" from artifacts a
    left join visits v on v.artifact_id = a.id and v.user_id = ${actor.type === "user" ? actor.id : null}
    where a.project = ${project} and a.deleted_at is null and ${visibleTo(actor)}`;

function drawRead(row: FactsRow | undefined, { lang }: Screen): Piece {
  const [read, all] = JSON.parse(String(row?.["0"] ?? "[0,0]")) as [number, number];
  const pages = KIND_WORDS[lang].nPages;
  if (!read) return all > 0 && face(null, pages(all));
  return face(barOf(row!["0"]!), `${read}/${pages(all)}`);
}

const face = (first: Piece, second: Piece): Html => html`<span class="face">${first}<span>${second}</span></span>`;
