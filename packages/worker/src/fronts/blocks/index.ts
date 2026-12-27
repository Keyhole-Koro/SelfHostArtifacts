import type { FrontBlock, Shape } from "@rolltop/shared";
import { attempt } from "../../core/attempt.ts";
import { all, allOf, type Queries, type SomeAnswers, type Sql } from "../../core/sql.ts";
import type { AskedRow } from "../../issues/asked.ts";
import { html, type Piece } from "../../ui/html.ts";
import { isKnown } from "../check.ts";
import type { Look } from "../kinds.ts";
import type { Scene } from "../scene.ts";
import { blocksOf } from "../shape.ts";
import { FRONT_WORDS } from "../words.ts";
import { askQuery, drawAsk } from "./ask.ts";
import { drawFacts, type FactsRow, factsQuery } from "./facts.ts";
import { drawList, type ListRow, listQuery } from "./list.ts";
import { drawPage, type PageRow, pageQuery } from "./page.ts";
import { drawPick, type PickRow, pickQuery } from "./pick.ts";
import { allPages, drawSteps, type LeafRow } from "./tree.ts";

/** What the database has for a block, by what the block shows. A list of pages as a tree has all of them, in their order. */
export interface Rows {
  ask: AskedRow[];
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

function queryOf(block: FrontBlock, look: Look): Sql {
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
  }
}

/** What a block shows; nothing where it has nothing to show. */
export function drawBlock(block: FrontBlock, rows: AnyRows | undefined, scene: Scene): Piece {
  const t = FRONT_WORDS[scene.screen.lang];
  if (!rows) return html`<p class="empty">${isKnown(block) ? t.cannotShow : t.newerBlock}</p>`;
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
export async function fill<Rows extends unknown[] | []>(
  shape: Shape,
  look: Look,
  also?: Queries<Rows>,
): Promise<{ filled: Filled; also: SomeAnswers<Rows> }> {
  const { db } = look.reader;
  const asked = blocksOf(shape).flatMap(({ block }) =>
    isKnown(block) ? [{ id: block.id, query: queryOf(block, look) }] : [],
  );
  // All pages are often wanted three times: as a tree, for the steps to the next one, and to go on where one stopped.
  const others = (also ?? []) as readonly Sql[];
  const wanted = [...others, ...asked.map(({ query }) => query)];
  const queries = [...new Map(wanted.map((query) => [keyOf(query), query])).values()];
  const place = new Map(queries.map((query, i) => [keyOf(query), i]));

  let answers: (unknown[] | undefined)[];
  try {
    answers = await allOf(db, queries);
  } catch {
    answers = await Promise.all(
      queries.map(async (query) => {
        let rows: unknown[] | undefined;
        await attempt(`front of ${look.project}`, async () => {
          rows = await all(db, query);
        });
        return rows;
      }),
    );
  }
  const answerTo = (query: Sql) => answers[place.get(keyOf(query))!];
  return {
    filled: new Map(asked.map(({ id, query }) => [id, answerTo(query) as AnyRows | undefined])),
    also: others.map(answerTo) as SomeAnswers<Rows>,
  };
}

const keyOf = ({ text, values }: Sql): string => JSON.stringify([text, values]);
