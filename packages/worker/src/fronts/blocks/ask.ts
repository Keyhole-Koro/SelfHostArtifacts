import type { FrontBlock } from "@artifact/shared";
import { isOwner } from "../../access/access.ts";
import { type Sql, sql } from "../../core/sql.ts";
import { KINDS, type Look, rowsOf } from "../kinds.ts";

export type AskBlock = Extract<FrontBlock, { show: "ask" }>;

/** An issue that waits for the owner, with what is asked. */
export interface AskRow {
  key: string;
  title: string;
  since: string;
  /** JSON: the open questions, each `{ id, body, choices, author, as_of }`. None: it waits without saying for what. */
  questions: string;
  total: number;
}

const USUAL_LIMIT = 3;
/** Whoever asked waits for the answer: those first, then what is urgent, and what has waited longest. */
const FIRST_TO_ANSWER = sql`not exists (select 1 from issue_comments c where c.issue_id = i.id and c.asks = 1 and c.settled_at is null),
  ${KINDS.issues.rank["priority"]!}, i.decision_at, i.number`;
const QUESTIONS = sql`(select json_group_array(json_object('id', id, 'body', body, 'choices', json(coalesce(choices, '[]')), 'author', author_name, 'as_of', as_of))
  from (select id, body, choices, author_name, coalesce(edited_at, created_at) as as_of
    from issue_comments c where c.issue_id = i.id and c.asks = 1 and c.settled_at is null order by c.created_at, c.n))`;

/** Only the owner can answer, so nobody else sees that something is asked. */
export function askQuery({ limit = USUAL_LIMIT }: AskBlock, look: Look): Sql {
  const theirs = isOwner(look.reader.actor) ? sql`true` : sql`false`;
  return sql`select t.key || '-' || i.number as key, i.title, i.decision_at as since, ${QUESTIONS} as questions, one.total from (
      select i.id as row, row_number() over (order by ${FIRST_TO_ANSWER}) as at, count(*) over () as total
      from ${KINDS.issues.from} where ${rowsOf("issues", look, { waiting: true })} and ${theirs} order by at limit ${limit}
    ) one cross join ${KINDS.issues.from} where i.id = one.row order by one.at`;
}
