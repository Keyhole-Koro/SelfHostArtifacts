import type { Region } from "@artifact/shared";
import type { Sql } from "../core/sql.ts";
import type { Panes } from "../ui/frame.ts";
import type { Html, Piece } from "../ui/html.ts";
import type { Around } from "./around.ts";
import { type AnyRows, fill } from "./blocks/index.ts";
import { drawRegion } from "./regions.ts";
import { lastingPicks, type Scene } from "./scene.ts";
import { type Drawn, projectScreen } from "./screen.ts";
import { NO_BLOCKS } from "./standard.ts";
import { shapeFor } from "./waiting.ts";

/** What stands in a project in the place of its front: all of a kind, a page, an issue. */
export interface Inside extends Pick<Drawn, "title" | "trail" | "tools" | "acts" | "panel" | "bar" | "scripts"> {
  at: Exclude<Drawn["at"], "top">;
  /** What tells it from all others of the same place, so that it begins at its top. */
  view: string;
  /** Its id, if it is a page. The blocks around it mark it, and lead to the ones before and after it. */
  page?: string | undefined;
  /** What it asks the database, in one round trip with the blocks around it. */
  queries?: readonly Sql[];
  /** Draws it from the answers. One is undefined where the database gave none. */
  draw(answers: (AnyRows | undefined)[], scene: Scene): InsideDrawn;
}

export interface InsideDrawn extends Pick<Drawn, "chosen" | "toast" | "tools" | "acts"> {
  centre: Panes["centre"];
  right?: Piece;
  /** Above what the front has in the left pane. */
  left?: Piece;
}

/**
 * A screen inside of a project. What stands around it is the front of the project, so that only the centre changes when
 * one goes there.
 */
export async function inside(it: Around, thing: Inside): Promise<Html> {
  const { screen, look, mayChange } = it;
  const { queries = [], draw, page, ...rest } = thing;
  const shape = shapeFor(look.reader.actor, it.front?.shape ?? NO_BLOCKS);
  // What was picked for one place alone narrows nothing outside of it.
  const outside = { ...look, picked: lastingPicks(shape, look) };
  const { centre: _centre, right: _right, ...frame } = shape.frame;
  const { filled, also } = await fill({ ...shape, frame }, outside, queries);

  const scene = (region: Region): Scene => ({
    screen,
    look: outside,
    region,
    open: it.spot.open,
    page,
    answers: mayChange,
  });
  const around = (region: Region) => drawRegion(shape, filled, scene(region));
  const { centre, right, left, ...drawn } = draw(also, scene("centre"));
  const blocks = around("left");
  return projectScreen(it, {
    ...rest,
    shape,
    regions: {
      header: around("header"),
      left: left && blocks ? [left, blocks] : (left ?? blocks),
      centre,
      right,
      footer: around("footer"),
    },
    ...drawn,
  });
}
