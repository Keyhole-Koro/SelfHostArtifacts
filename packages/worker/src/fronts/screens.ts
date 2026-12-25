import type { FrontKind, Region, Shape } from "@artifact/shared";
import { type Context, Hono } from "hono";
import { projectVisibleTo } from "../access/access.ts";
import { signedIn } from "../accounts/session.ts";
import type { AppEnv } from "../core/app.ts";
import { first, type Sql, sql } from "../core/sql.ts";
import { drawPane, type PaneRow, paneQuery } from "../issues/pane.ts";
import { projectNamed } from "../projects/spaces.ts";
import { projectAddress } from "../ui/frame.ts";
import { type Html, html } from "../ui/html.ts";
import { addressWith } from "../ui/screen.ts";
import { type Around, around } from "./around.ts";
import { drawPlaces } from "./arranging.ts";
import { type Filled, fill, type Rows } from "./blocks/index.ts";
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

/** The screens of projects. */
export const frontScreens = new Hono<AppEnv>();

frontScreens.get("/p/:project", signedIn, async (c) => {
  const it = await around(c, c.req.param("project"));
  if (!it) return elsewhere(c);
  return c.html(await (it.front ? frontScreen(it, it.front) : emptyScreen(it)));
});

frontScreens.get("/p/:project/:kind{issues|pages}", signedIn, async (c) => {
  const it = await around(c, c.req.param("project"));
  if (!it) return elsewhere(c);
  const list = await listScreen(it, c.req.param("kind") as FrontKind);
  return list ? c.html(list) : c.redirect(addressWith(it.screen.url, { page: null }), 302);
});

/** Whether anything is new on a screen of it that stays open. */
frontScreens.get("/p/:project/pulse", signedIn, async (c) => {
  const row = await first<PulseRow>(c.var.work.db, pulseQuery(c.var.work, c.req.param("project")));
  return row ? c.json({ pulse: pulseOf(c.var.viewer, row) }) : c.notFound();
});

/** Another spelling of a project's name leads to it, unless they may not know that it exists. */
async function elsewhere(c: Context<AppEnv>) {
  const { db, actor } = c.var.work;
  const asked = c.req.param("project")!;
  const name = await projectNamed(db, asked);
  const isThere =
    name !== asked && (await first(db, sql`select 1 as yes where ${projectVisibleTo(actor, sql`${name}`)}`));
  const { pathname, search } = new URL(c.req.url);
  const [, , , ...inside] = pathname.split("/");
  return isThere ? c.redirect([projectAddress(name), ...inside].join("/") + search, 302) : c.notFound();
}

async function frontScreen(it: Around, front: Front): Promise<Html> {
  const { screen, spot, look, mayChange } = it;
  const { shape, marks, bar, arranging } = await viewOf(it, front);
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
          inner: drawPane((beside[0] as PaneRow[])[0], screen, { mayAnswer: mayChange }),
          close: addressWith(screen.url, { open: null }),
        }
      : undefined,
    panel: panel && drawPanel(it, front, ((beside[0] ?? []) as StoredChange[]).map(changeOf)),
    bar,
    arranging,
  });
}

/** The id of the page that stands in the centre. */
function pageShown(shape: Shape, filled: Filled): string | undefined {
  const block = blocksOf(shape).find((placed) => placed.block.show === "page")?.block;
  return block && (filled.get(block.id) as Rows["page"] | undefined)?.[0]?.id;
}
