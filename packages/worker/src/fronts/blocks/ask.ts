import type { FrontBlock } from "@artifact/shared";
import { isOwner } from "../../access/access.ts";
import { type Sql, sql } from "../../core/sql.ts";
import { type AskedIssue, answers, QUESTIONS } from "../../issues/asked.ts";
import { type Html, html } from "../../ui/html.ts";
import { more, title } from "../../ui/parts.ts";
import { KINDS, type Look, rowsOf } from "../kinds.ts";
import { type Draw, listAddress, rowAddress } from "../scene.ts";
import { FRONT_WORDS } from "../words.ts";

export type AskBlock = Extract<FrontBlock, { show: "ask" }>;

/** An issue that waits for the owner, with what is asked. */
export interface AskRow extends AskedIssue {
  total: number;
}

const USUAL_LIMIT = 3;
/** Whoever asked waits for the answer: those first, then what is urgent, and what has waited longest. */
const FIRST_TO_ANSWER = sql`not exists (select 1 from issue_comments c where c.issue_id = i.id and c.asks = 1 and c.settled_at is null),
  ${KINDS.issues.rank["priority"]!}, i.decision_at, i.number`;

/** Only the owner can answer, so nobody else sees that something is asked. */
export function askQuery({ limit = USUAL_LIMIT }: AskBlock, look: Look): Sql {
  const theirs = isOwner(look.reader.actor) ? sql`true` : sql`false`;
  return sql`select t.key || '-' || i.number as key, i.title, i.decision_at as since, ${QUESTIONS} as questions, one.total from (
      select i.id as row, row_number() over (order by ${FIRST_TO_ANSWER}) as at, count(*) over () as total
      from ${KINDS.issues.from} where ${rowsOf("issues", look, { waiting: true })} and ${theirs} order by at limit ${limit}
    ) one cross join ${KINDS.issues.from} where i.id = one.row order by one.at`;
}

/** One question stands open, the others are a line each: answering one thing after the other is easier than choosing. */
export const drawAsk: Draw<AskBlock, AskRow[]> = (_block, rows, scene) => {
  if (!rows.length) return null;
  const { screen, look, answers: mayAnswer } = scene;
  const t = FRONT_WORDS[screen.lang];
  const others = rows[0]!.total - rows.length;
  return html`<div class="asks">${rows.map((row, i): Html => asked(row, i === 0))}</div>${
    others > 0 ? more(listAddress(look.project, "issues", { waiting: true }), t.others(others)) : null
  }`;

  function asked(row: AskRow, open: boolean): Html {
    return html`<details class="q" name="asked" data-key="${row.key}"${open ? html` open` : null}><summary class="q-top"><span class="dot"></span><span class="t">${title(row.title)}</span><a class="k" href="${rowAddress(scene, "issues", row.key)}">${row.key}</a></summary><div class="in">${answers(row, screen, { mayAnswer })}</div></details>`;
  }
};
