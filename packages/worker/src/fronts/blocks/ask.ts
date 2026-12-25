import type { FrontBlock } from "@artifact/shared";
import { isOwner } from "../../access/access.ts";
import { type Sql, sql } from "../../core/sql.ts";
import { type AskedIssue, askedQuery, drawAsked } from "../../issues/asked.ts";
import { type Html, html } from "../../ui/html.ts";
import { more } from "../../ui/parts.ts";
import { rowsOf, type WideLook } from "../kinds.ts";
import { type Draw, listAddress, rowAddress, type Scene } from "../scene.ts";
import { FRONT_WORDS } from "../words.ts";

export type AskBlock = Extract<FrontBlock, { show: "ask" }>;
export const asks = (block: FrontBlock): block is AskBlock => block.show === "ask";

/** An issue that waits for the owner, with what is asked. */
export interface AskRow extends AskedIssue {
  total: number;
}

const USUAL_LIMIT = 5;

/** Only the owner can answer, so nobody else sees that something is asked. */
export function askQuery({ limit = USUAL_LIMIT }: Pick<AskBlock, "limit">, look: WideLook, skip = 0): Sql {
  const theirs = isOwner(look.reader.actor) ? sql`true` : sql`false`;
  return askedQuery(sql`${rowsOf("issues", look, { waiting: true })} and ${theirs}`, limit, skip);
}

export const drawAsk: Draw<AskBlock, AskRow[]> = (_block, rows, scene) => {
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

export const drawAskedIn = (rows: AskRow[], scene: Scene): Html =>
  drawAsked(rows, scene.screen, {
    mayAnswer: scene.answers,
    leadsTo: (key) => rowAddress(scene, "issues", key),
    named: !!scene.projects,
  });
