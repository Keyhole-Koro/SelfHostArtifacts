import type { FrontKind } from "@artifact/shared";
import type { Sql } from "../../core/sql.ts";
import { drawPane, type PaneRow, paneQuery } from "../../issues/pane.ts";
import type { Html, Piece } from "../../ui/html.ts";
import { addressWith } from "../../ui/screen.ts";
import type { Around } from "../around.ts";
import type { AnyRows } from "../blocks/index.ts";
import { inside } from "../inside.ts";
import { placeAddress, type Scene } from "../scene.ts";
import { issueList } from "./issues.ts";
import { pageList } from "./pages.ts";

/** What the full list of a kind asks the database, and how it draws the answers. */
export interface FullList {
  /** How many rows a part of the list has, and all parts together. */
  size: number;
  total: number;
  queries: Sql[];
  /** An answer is undefined where the database gave none. */
  draw(answers: (AnyRows | undefined)[], scene: Scene): Piece;
}

const LISTS: Record<FrontKind, (it: Around) => FullList> = { issues: issueList, pages: pageList };

/** Everything of a kind that there is in a project. Undefined: this part of the list is not there any more. */
export async function listScreen(it: Around, kind: FrontKind): Promise<Html | undefined> {
  const { screen, spot, mayChange } = it;
  const look = { ...it.look, text: spot.text };
  const { project, picked } = look;
  const list = LISTS[kind]({ ...it, look });
  if (spot.part > 1 && (spot.part - 1) * list.size >= list.total) return undefined;
  const { open } = spot;
  return inside(it, {
    at: kind,
    view: [placeAddress({ project, picked }, kind), spot.order, spot.part].join(" "),
    queries: open ? [...list.queries, paneQuery(look.reader, project, open)] : list.queries,
    draw: (answers, scene) => ({
      centre: list.draw(answers, { ...scene, look }),
      chosen: open
        ? {
            label: open,
            inner: drawPane(answers.at(-1) as PaneRow[] | undefined, screen, { mayAnswer: mayChange }),
            close: addressWith(screen.url, { open: null }),
          }
        : undefined,
    }),
  });
}
