import type { Fact, FrontBlock } from "@artifact/shared";
import { type Sql, sql } from "../../core/sql.ts";
import { column, columns, KINDS, type Look, rowsOf } from "../kinds.ts";

export type FactsBlock = Extract<FrontBlock, { show: "facts" }>;

/** One row, with a column for each fact in its place: "0", "1", … A text or a link has null in it. */
export type FactsRow = Record<string, string | number | null>;

export const factsQuery = ({ items }: FactsBlock, look: Look): Sql =>
  sql`select ${columns(items.map((fact, i) => column(factValue(fact, look), String(i))))}`;

/** How many there are, as a number; how many of them are done, as JSON `[done, all]`; when one changed last, as a time. */
function factValue({ of, take, where }: Fact, look: Look): Sql {
  if (!of || !take) return sql`null`;
  const { from, value } = KINDS[of];
  const rows = (closed: boolean) => sql`from ${from} where ${rowsOf(of, look, where, { closed })}`;
  if (take === "count") return sql`(select count(*) ${rows(false)})`;
  if (take === "last") return sql`(select max(${value["updated"]!}) ${rows(true)})`;
  return sql`(select json_array(count(*) filter (where i.state = 'done'), count(*)) ${rows(true)} and i.state <> 'canceled')`;
}
