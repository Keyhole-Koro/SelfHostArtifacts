import { FRONT_FIELDS, type FrontBlock, type FrontKind, type IssueState } from "@artifact/shared";
import { type Sql, sql } from "../../core/sql.ts";
import { treeQuery } from "../../pages/tree.ts";
import { column, columns, KINDS, type Look, rowsOf } from "../kinds.ts";

export type ListBlock = Extract<FrontBlock, { show: "list" }>;

/** A row of a list. `id` is what opens it: the key of an issue, the id of a page. */
export interface ListRow {
  id: string;
  title: string;
  /** Of an issue. */
  state?: IssueState;
  waiting?: number;
  /** How many rows there are, of which the list shows the first. */
  total: number;
  /** The other fields that the list shows, as KINDS has them. */
  [field: string]: string | number | null | undefined;
}

const USUAL_FIELDS: Record<FrontKind, readonly string[]> = {
  issues: ["title", "key", "updated"],
  pages: ["title", "updated"],
};
const USUAL_LIMIT = 20;

export const fieldsOf = ({ of, fields }: ListBlock): readonly string[] =>
  (fields ?? USUAL_FIELDS[of]).filter((field) => Object.hasOwn(FRONT_FIELDS[of], field));

export function listQuery(block: ListBlock, look: Look): Sql {
  const { of, where, group, sort } = block;
  if (block.as === "tree") return treeQuery(look.reader.actor, look.project);

  const kind = KINDS[of];
  const field = sort?.replace(/^-/, "");
  const order = [
    ...(group && kind.rank[group] ? [kind.rank[group]] : []),
    ...(field && kind.rank[field] ? [sort === field ? kind.rank[field] : sql`${kind.rank[field]} desc`] : []),
    kind.usual,
  ];
  const wanted = [...new Set([...fieldsOf(block), ...(group ? [group] : []), "title"])];
  const shown = [
    column(of === "issues" ? KINDS.issues.value["key"]! : kind.id, "id"),
    ...(of === "issues" ? ["state", "waiting"].map((name) => column(kind.value[name]!, name)) : []),
    ...wanted
      .filter((name) => of === "pages" || !["state", "waiting"].includes(name))
      .map((name) => column(kind.value[name]!, name)),
  ];
  // First which rows, then what they show, so that nothing is looked up for a row that is left out.
  return sql`select ${columns(shown)}, one.total from (
      select ${column(kind.id, "row")}, row_number() over (order by ${columns(order)}) as at, count(*) over () as total
      from ${kind.from} where ${rowsOf(of, look, where)} order by at limit ${block.limit ?? USUAL_LIMIT}
    ) one cross join ${kind.from} where ${kind.id} = one.row order by one.at`;
}
