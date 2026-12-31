import type { FrontBlock } from "@codesk/shared";
import { isOwner } from "../../access/access.ts";
import { type Sql, sql } from "../../core/sql.ts";
import { type AskedRow, askedQuery, drawAsked } from "../../issues/asked.ts";
import { type Html, html } from "../../ui/html.ts";
import { more } from "../../ui/parts.ts";
import { rowsOf, type WideLook } from "../kinds.ts";
import { type Draw, listAddress, rowAddress, type Scene } from "../scene.ts";
import { FRONT_WORDS } from "../words.ts";

export type AskBlock = Extract<FrontBlock, { show: "ask" }>;
export const asks = (block: FrontBlock): block is AskBlock => block.show === "ask";

const USUAL_LIMIT = 5;

/** What waits for the owner. Nobody else has such a block (waiting.ts): what they are asked is at home, and in the sprint. */
export function askQuery({ limit = USUAL_LIMIT }: Pick<AskBlock, "limit">, look: WideLook, skip = 0): Sql<AskedRow> {
  const theirs = isOwner(look.reader.actor) ? sql`true` : sql`false`;
  return askedQuery(look.reader, sql`${rowsOf("issues", look, { waiting: true })} and ${theirs}`, { limit, skip });
}

export const drawAsk: Draw<AskBlock, AskedRow[]> = (_block, rows, scene) => {
  if (!rows.length) return null;
  const others = rows[0]!.total - rows.length;
  const all = listAddress(scene.look, "issues", { waiting: true });
  return html`${drawAskedIn(rows, scene)}${others > 0 ? more(all, FRONT_WORDS[scene.screen.lang].others(others)) : null}`;
};

/** That nothing waits, or nothing of what is picked. */
export const drawNothingWaits = ({ screen, look }: Scene): Html => {
  const t = FRONT_WORDS[screen.lang].nothing;
  return html`<p class="empty">${look.picked.issues ? t.waitingHere : t.waiting}</p>`;
};

export const drawAskedIn = (rows: AskedRow[], scene: Scene): Html =>
  drawAsked(rows, scene.screen, {
    mayAnswer: scene.answers,
    leadsTo: (key) => rowAddress(scene, "issues", key),
    named: !!scene.projects,
  });
