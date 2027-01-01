import { type FrontKind, type IssueState, isClosed } from "@codesk/shared";
import { isOwner } from "../../access/access.ts";
import { type Sql, sql } from "../../core/sql.ts";
import { waitsFor } from "../../issues/whose.ts";
import { KINDS, rowsOf, type WideLook } from "../kinds.ts";

/**
 * How many rows the full list of a kind has: of issues for each state, of pages in all. It is asked together with what
 * stands around the list, so that the list knows what to ask for before it asks for rows.
 */
export interface CountRow {
  /** Null: of pages. */
  state: IssueState | null;
  n: number;
  /** How many of them wait for the owner to answer. */
  waits: number;
  /** While one looks for words: which issues have them, as JSON. To look through all texts costs much, so it is done once. */
  found: string | null;
}

/** The issues that have the words, for Look.found. */
export const foundIn = (counted: CountRow[]): number[] =>
  counted.flatMap(({ found }) => JSON.parse(found ?? "[]") as number[]);

/** There are more closed issues every day, and nobody needs their exact number: from here on there are "100+". */
export const MANY = 100;

/**
 * They look for something, by words or by what an issue has. That is often done already, so where nothing open fits, the
 * list shows what is closed.
 */
export const isNarrowed = ({ text, picked: { issues = {} } }: WideLook): boolean =>
  !!text || ["milestone", "label", "priority"].some((field) => field in issues);

/**
 * Whichever state is picked, it counts the others too, as each of them is a place to go to. Undefined: these are all pages
 * of a project, which are counted for its front.
 */
export function countQuery(kind: FrontKind, look: WideLook): Sql<CountRow> | undefined {
  const { from, row } = KINDS[kind];
  const { state, waiting: _, ...others } = look.picked[kind] ?? {};
  const free = { ...look, picked: { [kind]: others } };
  if (kind === "pages") {
    if (look.project && !look.text && !look.picked.pages) return undefined;
    return sql`select null as state, count(*) as n, 0 as waits, null as found from ${from} where ${rowsOf(kind, free)}`;
  }

  const found = look.text ? sql`json_group_array(${row})` : sql`null`;
  const waits = isOwner(look.reader.actor) ? sql`coalesce(sum(${waitsFor(look.reader.actor)}), 0)` : sql`0`;
  const byState = (closed: boolean) =>
    sql<CountRow>`select i.state, count(*) as n, ${waits} as waits, ${found} as found
      from ${from} where ${rowsOf(kind, free, {}, { closed })} group by i.state`;
  if (look.text || [state].flat().some((one) => isClosed(one as IssueState))) return byState(true);
  // Those that the list shows are counted to the end.
  const most = isNarrowed(look) ? sql`case when exists (select 1 from open) then ${MANY} else -1 end` : sql`${MANY}`;
  const closed = (one: IssueState) =>
    sql`select ${one}, count(*), 0, null from (select 1 from ${from} where ${rowsOf(kind, free, { state: one })} limit ${most})`;
  return sql`with open as materialized (${byState(false)})
    select * from open union all ${closed("done")} union all ${closed("canceled")}`;
}
