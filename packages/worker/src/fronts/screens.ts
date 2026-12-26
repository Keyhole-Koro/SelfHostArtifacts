import type { FrontBlock, FrontKind, Region, Shape } from "@artifact/shared";
import { Hono } from "hono";
import { signedIn, stillSignedIn } from "../accounts/session.ts";
import type { AppEnv } from "../core/app.ts";
import { first, type Sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { drawPane, type PaneRow, paneQuery } from "../issues/pane.ts";
import type { Html } from "../ui/html.ts";
import { addressWith } from "../ui/screen.ts";
import { dateNow } from "../ui/when.ts";
import { type Around, around } from "./around.ts";
import { drawPlaces } from "./arranging.ts";
import { asks } from "./blocks/ask.ts";
import { type Filled, fill, type Rows } from "./blocks/index.ts";
import { pageIn } from "./blocks/page.ts";
import { emptyScreen } from "./empty.ts";
import type { Front } from "./fronts.ts";
import { listScreen } from "./lists/index.ts";
import { goneQuery } from "./milestones.ts";
import { drawPanel, HISTORY } from "./panel.ts";
import { type PulseRow, pulseOf, pulseQuery } from "./pulse.ts";
import { chipsOf, drawBelow, drawRegion, pagesOf, wayToAsked } from "./regions.ts";
import type { Scene } from "./scene.ts";
import { projectScreen } from "./screen.ts";
import { blocksOf } from "./shape.ts";
import { changeOf, historyQuery, type StoredChange, seeMarked } from "./store.ts";
import { panesWith, viewOf } from "./view.ts";
import { shapeFor } from "./waiting.ts";

/** The screens of projects. */
export const frontScreens = new Hono<AppEnv>();

frontScreens.get("/p/:project", signedIn, async (c) => {
  const it = await around(c, c.req.param("project"));
  if (it instanceof Response) return it;
  const { spot, named, screen } = it;
  if (spot.idea !== undefined && named?.state !== "waits") {
    // Agents hand out this address, and it is opened long after. The history says what became of the idea.
    const panel = named && !spot.open ? "past" : null;
    return c.redirect(addressWith(screen.url, { idea: null, side: null, panel }), 302);
  }
  return c.html(await (it.front ? frontScreen(c.var.work, it, it.front) : emptyScreen(c.var.work, it)));
});

frontScreens.get("/p/:project/:kind{issues|pages}", signedIn, async (c) => {
  const kind = c.req.param("kind") as FrontKind;
  const it = await around(c, c.req.param("project"), kind);
  if (it instanceof Response) return it;
  const list = await listScreen(it, kind);
  return list ? c.html(list) : c.redirect(addressWith(it.screen.url, { page: null }), 302);
});

/** Whether anything is new on a screen of it that stays open. */
frontScreens.get("/p/:project/pulse", stillSignedIn, async (c) => {
  const row = await first<PulseRow>(c.var.work.db, pulseQuery(c.var.work, c.req.param("project")));
  return row ? c.json({ pulse: pulseOf(row) }) : c.notFound();
});

async function frontScreen(work: Work, it: Around, front: Front): Promise<Html> {
  const { spot, look, mayChange } = it;
  const { shape: whole, marks, above, hasNew, bar, compares, arranging } = viewOf(it, front);
  const shape = shapeFor(work.actor, whole);
  // While two fronts are compared, what is other is in sight, whatever is folded.
  const unfolded = Object.fromEntries(compares ? panesWith(marks, shape).map((pane) => [pane, false]) : []);
  const screen = { ...it.screen, folded: { ...it.screen.folded, ...unfolded } };
  // One thing at a time stands beside the centre, and nothing while two screens are compared.
  const panel = mayChange && !bar ? spot.panel : undefined;
  const open = !panel && !arranging && !compares ? spot.open : undefined;

  const asked: Sql[] = [goneQuery(look.project, shape)];
  if (open) asked.push(paneQuery(look.reader, look.project, open));
  if (panel === "past") asked.push(historyQuery(look.project, HISTORY));
  const { filled, also } = await fill(shape, look, asked);
  const [milestones, beside] = also;
  const gone = (milestones as { name: string }[] | undefined)?.map(({ name }) => name);

  const page = pageShown(shape, filled);
  const scene = (region: Region): Scene => ({
    ...{ screen, look, region, open, page, isOffered: true, answers: mayChange, gone: gone ?? [] },
  });
  const draw = (region: Region) =>
    arranging ? drawPlaces(shape, filled, scene(region), spot.block) : drawRegion(shape, filled, scene(region), marks);
  const below = (region: Region, those: (block: FrontBlock) => boolean) =>
    drawBelow(shape, filled, scene(region), marks, those);
  // A narrow window has no room for the panes. So the centre begins with what waits for an answer in one of them, then has
  // what has tape around it at the left, and ends with the rest of the right one.
  const centre = () => [
    chipsOf(shape, filled, scene("centre")),
    below("left", asks),
    below("right", asks),
    above,
    below("left", (block) => !!marks.get(block.id)?.tape && !asks(block)),
    draw("centre"),
    pagesOf(shape, filled, scene("centre"), marks),
    below("right", (block) => !asks(block)),
  ];
  if (hasNew) work.later("front", () => seeMarked(work.db, look.project, dateNow(screen.clock)));

  return projectScreen(
    { ...it, screen },
    {
      at: "top",
      toAsked: !arranging && wayToAsked(shape, filled, screen, !!(open || panel)),
      shape,
      regions: {
        header: draw("header"),
        left: draw("left"),
        centre: arranging ? draw("centre") : centre,
        right: draw("right"),
        footer: draw("footer"),
      },
      chosen: open
        ? {
            label: open,
            inner: drawPane(beside as PaneRow[] | undefined, screen, { mayAnswer: mayChange }),
            close: addressWith(screen.url, { open: null }),
          }
        : undefined,
      panel: panel && drawPanel(it, front, (beside as StoredChange[] | undefined)?.map(changeOf)),
      bar,
      arranging,
    },
  );
}

/** The id of the page that stands in the centre. */
function pageShown(shape: Shape, filled: Filled): string | undefined {
  const block = blocksOf(shape)
    .map((placed) => placed.block)
    .find((one) => one.show === "page");
  return block && pageIn(block, (filled.get(block.id) ?? []) as Rows["page"])?.id;
}
