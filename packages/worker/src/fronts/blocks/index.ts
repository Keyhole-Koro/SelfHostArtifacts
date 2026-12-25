import type { FrontBlock, Shape } from "@artifact/shared";
import { attempt } from "../../core/attempt.ts";
import { all, allOf, type Sql } from "../../core/sql.ts";
import { html, type Piece } from "../../ui/html.ts";
import type { Look } from "../kinds.ts";
import type { Scene } from "../scene.ts";
import { blocksOf } from "../shape.ts";
import { FRONT_WORDS } from "../words.ts";
import { type AskRow, askQuery, drawAsk } from "./ask.ts";
import { drawFacts, type FactsRow, factsQuery } from "./facts.ts";
import { drawList, type ListRow, listQuery } from "./list.ts";
import { drawPage, type PageRow, pageQuery } from "./page.ts";
import { drawPick, type PickRow, pickQuery } from "./pick.ts";
import { allPages, drawSteps, type LeafRow } from "./tree.ts";

/** What the database has for a block, by what the block shows. A list of pages as a tree has all of them, in their order. */
export interface Rows {
  ask: AskRow[];
  list: ListRow[] | LeafRow[];
  pick: PickRow[];
  facts: FactsRow[];
  page: PageRow[];
  steps: LeafRow[];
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
      return allPages(look);
    default:
      return undefined; // Written by a newer version of the site than this one.
  }
}

/** What a block shows; nothing where it has nothing to show. */
export function drawBlock(block: FrontBlock, rows: AnyRows | undefined, scene: Scene): Piece {
  if (!rows) return html`<p class="empty">${FRONT_WORDS[scene.screen.lang].cannotShow}</p>`;
  switch (block.show) {
    case "ask":
      return drawAsk(block, rows as Rows["ask"], scene);
    case "list":
      return drawList(block, rows as Rows["list"], scene);
    case "pick":
      return drawPick(block, rows as Rows["pick"], scene);
    case "facts":
      return drawFacts(block, rows as Rows["facts"], scene);
    case "page":
      return drawPage(block, rows as Rows["page"], scene);
    case "steps":
      return drawSteps(rows as Rows["steps"], scene);
  }
}

/**
 * Asks for all blocks at once, and for whatever else the screen needs. When that fails, one by one: a block that cannot
 * be shown must not take the others along. What got no answer is undefined, which is not the same as no rows.
 */
export async function fill(
  shape: Shape,
  look: Look,
  also: readonly Sql[] = [],
): Promise<{ filled: Filled; also: (AnyRows | undefined)[] }> {
  const { db } = look.reader;
  const asked = blocksOf(shape).flatMap(({ block }) => {
    const query = queryOf(block, look);
    return query ? [{ id: block.id, query }] : [];
  });
  // All pages are often wanted three times: as a tree, for the steps to the next one, and to go on where one stopped.
  const wanted = [...also, ...asked.map(({ query }) => query)];
  const queries = [...new Map(wanted.map((query) => [keyOf(query), query])).values()];
  const place = new Map(queries.map((query, i) => [keyOf(query), i]));

  let answers: (AnyRows | undefined)[];
  try {
    answers = await allOf<object[]>(db, queries);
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
  const answerTo = (query: Sql) => answers[place.get(keyOf(query))!];
  return {
    filled: new Map(asked.map(({ id, query }) => [id, answerTo(query)])),
    also: also.map(answerTo),
  };
}

const keyOf = ({ text, values }: Sql): string => JSON.stringify([text, values]);
