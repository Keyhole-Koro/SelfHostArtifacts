import type { FrontKind, Region } from "@artifact/shared";
import type { Sql } from "../../core/sql.ts";
import { drawPane, type PaneRow, paneQuery } from "../../issues/pane.ts";
import type { Html, Piece } from "../../ui/html.ts";
import { addressWith } from "../../ui/screen.ts";
import type { Around } from "../around.ts";
import { type AnyRows, fill } from "../blocks/index.ts";
import { drawRegion } from "../regions.ts";
import { lastingPicks, placeAddress, type Scene } from "../scene.ts";
import { projectScreen } from "../screen.ts";
import { NO_BLOCKS } from "../standard.ts";
import { shapeFor } from "../waiting.ts";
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

/**
 * Everything of a kind that there is in a project. What stands around it is the front of the project, so that only the
 * centre changes when one goes there. Undefined: this part of the list is not there any more.
 */
export async function listScreen(it: Around, kind: FrontKind): Promise<Html | undefined> {
  const { screen, spot, look, mayChange } = it;
  const shape = shapeFor(look.reader.actor, it.front?.shape ?? NO_BLOCKS);
  const inside = { ...look, text: spot.text };
  const list = LISTS[kind]({ ...it, look: inside });
  if (spot.part > 1 && (spot.part - 1) * list.size >= list.total) return undefined;

  // What was picked or looked for in this list narrows nothing outside of it.
  const outside = { ...look, picked: lastingPicks(shape, look) };
  const { centre: _centre, right: _right, ...frame } = shape.frame;
  const pane = spot.open ? [paneQuery(look.reader, look.project, spot.open)] : [];
  const { filled, also } = await fill({ ...shape, frame }, outside, [...list.queries, ...pane]);

  const scene = (region: Region): Scene => ({ screen, look: outside, region, open: spot.open, answers: mayChange });
  const around = (region: Region) => drawRegion(shape, filled, scene(region));
  const { picked } = look;
  return projectScreen(it, {
    at: kind,
    view: [placeAddress({ project: look.project, picked }, kind), spot.order, spot.part].join(" "),
    shape,
    regions: {
      header: around("header"),
      left: around("left"),
      centre: list.draw(also, { ...scene("centre"), look: inside }),
      footer: around("footer"),
    },
    chosen: spot.open
      ? {
          label: spot.open,
          inner: drawPane(also.at(-1) as PaneRow[] | undefined, screen, { mayAnswer: mayChange }),
          close: addressWith(screen.url, { open: null }),
        }
      : undefined,
  });
}
