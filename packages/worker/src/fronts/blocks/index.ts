import type { FrontBlock, Shape } from "@artifact/shared";
import { attempt } from "../../core/attempt.ts";
import { all, allOf, type Sql } from "../../core/sql.ts";
import { type TreeRow, treeQuery } from "../../pages/tree.ts";
import type { Look } from "../kinds.ts";
import { blocksOf } from "../shape.ts";
import { type AskRow, askQuery } from "./ask.ts";
import { type FactsRow, factsQuery } from "./facts.ts";
import { type ListRow, listQuery } from "./list.ts";
import { type PageRow, pageQuery } from "./page.ts";
import { type PickRow, pickQuery } from "./pick.ts";

/** What the database has for a block, by what the block shows. A list of pages as a tree has the rows of the tree. */
export interface Rows {
  ask: AskRow[];
  list: ListRow[] | TreeRow[];
  pick: PickRow[];
  facts: FactsRow[];
  page: PageRow[];
  steps: TreeRow[];
}
/** Rows as they come. What they are depends on what their block shows: `rows as Rows["ask"]`. */
export type AnyRows = object[];

/** The rows of all blocks of a front, by the id of the block. One that could not be asked has none. */
export type Filled = ReadonlyMap<string, AnyRows | undefined>;

function queryOf(block: FrontBlock, look: Look): Sql | undefined {
  switch (block.show) {
    case "ask":
      return askQuery(block, look);
    case "list":
      return listQuery(block, look);
    case "pick":
      return pickQuery(block, look);
    case "facts":
      return factsQuery(block, look);
    case "page":
      return pageQuery(block, look);
    case "steps":
      return treeQuery(look.reader.actor, look.project);
    default:
      return undefined; // Written by a newer version of the site than this one.
  }
}

/** Asks for all blocks at once. When that fails, one by one: a block that cannot be shown must not take the others along. */
export async function fill(shape: Shape, look: Look): Promise<Filled> {
  const { db } = look.reader;
  const asked = blocksOf(shape).flatMap(({ block }) => {
    const query = queryOf(block, look);
    return query ? [{ id: block.id, query }] : [];
  });
  // The tree is often wanted twice, at the left and for the steps to the next page.
  const queries = [...new Map(asked.map(({ query }) => [keyOf(query), query])).values()];
  const place = new Map(queries.map((query, i) => [keyOf(query), i]));

  let answers: (AnyRows | undefined)[];
  try {
    answers = await allOf<AnyRows[]>(db, queries);
  } catch {
    answers = await Promise.all(
      queries.map(async (query) => {
        let rows: AnyRows | undefined;
        await attempt(`front of ${look.project}`, async () => {
          rows = await all(db, query);
        });
        return rows;
      }),
    );
  }
  return new Map(asked.map(({ id, query }) => [id, answers[place.get(keyOf(query))!]]));
}

const keyOf = ({ text, values }: Sql): string => JSON.stringify([text, values]);
