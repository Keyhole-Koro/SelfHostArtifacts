import type { FrontKind, Region, Shape } from "@artifact/shared";
import { Hono } from "hono";
import { signedIn } from "../accounts/session.ts";
import type { AppEnv } from "../core/app.ts";
import { first, type Sql } from "../core/sql.ts";
import { drawPane, type PaneRow, paneQuery } from "../issues/pane.ts";
import { type Html, html } from "../ui/html.ts";
import { addressWith } from "../ui/screen.ts";
import { type Around, around } from "./around.ts";
import { drawPlaces } from "./arranging.ts";
import { type Filled, fill, type Rows } from "./blocks/index.ts";
import { pageIn } from "./blocks/page.ts";
import type { Front } from "./fronts.ts";
import { listScreen } from "./lists/index.ts";
import { drawPanel, HISTORY } from "./panel.ts";
import { type PulseRow, pulseOf, pulseQuery } from "./pulse.ts";
import { chipsOf, drawRegion } from "./regions.ts";
import type { Scene } from "./scene.ts";
import { emptyScreen, projectScreen } from "./screen.ts";
import { blocksOf } from "./shape.ts";
import { changeOf, changesQuery, type StoredChange } from "./store.ts";
import { viewOf } from "./view.ts";
import { shapeFor } from "./waiting.ts";

/** The screens of projects. */
export const frontScreens = new Hono<AppEnv>();

frontScreens.get("/p/:project", signedIn, async (c) => {
  const it = await around(c, c.req.param("project"));
  if (it instanceof Response) return it;
  return c.html(await (it.front ? frontScreen(it, it.front) : emptyScreen(it)));
});

frontScreens.get("/p/:project/:kind{issues|pages}", signedIn, async (c) => {
  const kind = c.req.param("kind") as FrontKind;
  const it = await around(c, c.req.param("project"), kind);
  if (it instanceof Response) return it;
  const list = await listScreen(it, kind);
  return list ? c.html(list) : c.redirect(addressWith(it.screen.url, { page: null }), 302);
});

/** Whether anything is new on a screen of it that stays open. */
frontScreens.get("/p/:project/pulse", signedIn, async (c) => {
  const row = await first<PulseRow>(c.var.work.db, pulseQuery(c.var.work, c.req.param("project")));
  return row ? c.json({ pulse: pulseOf(c.var.viewer, row) }) : c.notFound();
});

async function frontScreen(it: Around, front: Front): Promise<Html> {
  const { screen, spot, look, mayChange } = it;
  const { shape: whole, marks, bar, arranging } = await viewOf(it, front);
  const shape = shapeFor(look.reader.actor, whole);
  // One thing at a time stands beside the centre, and nothing while two screens are compared.
  const panel = mayChange && !bar ? spot.panel : undefined;
  const open = !panel && !arranging && spot.idea === undefined ? spot.open : undefined;

  const also: Sql[] = open
    ? [paneQuery(look.reader, look.project, open)]
    : panel === "past"
      ? [changesQuery(look.project, HISTORY)]
      : [];
  const { filled, also: beside } = await fill(shape, look, also);

  const page = pageShown(shape, filled);
  const scene = (region: Region): Scene => ({ screen, look, region, open, page, answers: mayChange });
  const draw = (region: Region) =>
    arranging ? drawPlaces(shape, filled, scene(region), spot.block) : drawRegion(shape, filled, scene(region), marks);
  const chips = !arranging && chipsOf(shape, filled, scene("centre"));

  return projectScreen(it, {
    at: "top",
    shape,
    regions: {
      header: draw("header"),
      left: draw("left"),
      centre: html`${chips}${draw("centre")}`,
      right: draw("right"),
      footer: draw("footer"),
    },
    chosen: open
      ? {
          label: open,
          inner: drawPane(beside[0] as PaneRow[] | undefined, screen, { mayAnswer: mayChange }),
          close: addressWith(screen.url, { open: null }),
        }
      : undefined,
    panel: panel && drawPanel(it, front, (beside[0] as StoredChange[] | undefined)?.map(changeOf)),
    bar,
    arranging,
  });
}

/** The id of the page that stands in the centre. */
function pageShown(shape: Shape, filled: Filled): string | undefined {
  const block = blocksOf(shape)
    .map((placed) => placed.block)
    .find((one) => one.show === "page");
  return block && pageIn(block, (filled.get(block.id) ?? []) as Rows["page"])?.id;
}
