import type { FrontBlock, Region } from "@rolltop/shared";
import type { Queries, SomeAnswers } from "../core/sql.ts";
import type { Panes } from "../ui/frame.ts";
import { type Html, html, type Piece } from "../ui/html.ts";
import type { Around } from "./around.ts";
import { fill } from "./blocks/index.ts";
import { drawRegion } from "./regions.ts";
import { lastingPicks, type Scene } from "./scene.ts";
import { type Drawn, projectScreen } from "./screen.ts";
import { NO_BLOCKS } from "./standard.ts";
import { shapeFor } from "./waiting.ts";

/** What stands in a project in the place of its front: all of a kind, a page, an issue. */
export interface Inside<Rows extends unknown[]>
  extends Pick<Drawn, "title" | "trail" | "tools" | "acts" | "place" | "panel" | "bar" | "scripts"> {
  at: Exclude<Drawn["at"], "top">;
  /** Its id, if it is a page. The blocks around it mark it, and lead to the ones before and after it. */
  page?: string | undefined;
  /** What it asks the database, in one round trip with the blocks around it. */
  queries?: Queries<Rows>;
  /** Draws it from the answers. One is undefined where the database gave none. */
  draw(answers: SomeAnswers<Rows>, scene: Scene): InsideDrawn;
}

export interface InsideDrawn
  extends Pick<
    Drawn,
    "chosen" | "toast" | "tools" | "acts" | "trail" | "panel" | "opens" | "bar" | "filled" | "pulse" | "writing"
  > {
  centre: Panes["centre"];
  right?: Piece;
  /** Above what the front has in the left pane. */
  left?: Piece;
}

/**
 * A screen inside of a project. What stands around it is the front of the project, so that only the centre changes when
 * one goes there.
 */
export async function inside<Rows extends unknown[] | []>(it: Around, thing: Inside<Rows>): Promise<Html> {
  const { screen, look, mayChange } = it;
  const { queries, draw, page, ...rest } = thing;
  const shape = shapeFor(look.reader.actor, it.front?.shape ?? NO_BLOCKS);
  // What was picked for one place alone narrows nothing outside of it.
  const outside = { ...look, picked: lastingPicks(shape, look), page };
  const { header, left: beside, footer } = shape.frame;
  // The centre with all of a kind has whatever a list of that kind has at the left.
  const isRepeated = (block: FrontBlock) => !thing.title && block.show === "list" && block.of === thing.at;
  const frame = { header, left: beside?.filter((block) => !isRepeated(block)), footer };
  const { filled, also } = await fill({ ...shape, frame }, outside, queries);

  const scene = (region: Region): Scene => ({
    screen,
    look: outside,
    region,
    open: it.spot.open,
    page,
    answers: mayChange,
  });
  const around = (region: Region) => drawRegion({ ...shape, frame }, filled, scene(region));
  const { centre, right, left, ...drawn } = draw(also, scene("centre"));
  // Without them the pane stays where it is, with the places alone.
  const blocks = around("left") ?? (beside && html``);
  return projectScreen(it, {
    ...rest,
    shape,
    regions: {
      header: around("header"),
      left: left && blocks ? [left, blocks] : left || blocks,
      centre,
      right,
      footer: around("footer"),
    },
    ...drawn,
  });
}
