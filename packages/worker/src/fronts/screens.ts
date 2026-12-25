import type { FrontKind, Region, Shape } from "@artifact/shared";
import { type Context, Hono } from "hono";
import { signedIn } from "../accounts/session.ts";
import type { AppEnv } from "../core/app.ts";
import { first, type Sql } from "../core/sql.ts";
import type { Work } from "../core/work.ts";
import { drawPane, type PaneRow, paneQuery } from "../issues/pane.ts";
import { maySeeProject, projectNamed } from "../projects/projects.ts";
import { projectAddress } from "../ui/frame.ts";
import { type Html, html } from "../ui/html.ts";
import { addressWith } from "../ui/screen.ts";
import { dateNow } from "../ui/when.ts";
import { type Around, around } from "./around.ts";
import { drawPlaces } from "./arranging.ts";
import { type Filled, fill, type Rows } from "./blocks/index.ts";
import type { Front } from "./fronts.ts";
import { listScreen } from "./lists/index.ts";
import { goneQuery } from "./milestones.ts";
import { drawPanel, HISTORY } from "./panel.ts";
import { type PulseRow, pulseOf, pulseQuery } from "./pulse.ts";
import { chipsOf, drawRegion } from "./regions.ts";
import type { Scene } from "./scene.ts";
import { emptyScreen, projectScreen } from "./screen.ts";
import { blocksOf } from "./shape.ts";
import { changeOf, historyQuery, type StoredChange, seeMarked } from "./store.ts";
import { panesWith, viewOf } from "./view.ts";

/** The screens of projects. */
export const frontScreens = new Hono<AppEnv>();

frontScreens.get("/p/:project", signedIn, async (c) => {
  const it = await around(c, c.req.param("project"));
  if (!it) return elsewhere(c);
  const { spot, named, screen } = it;
  if (spot.idea !== undefined && named?.state !== "waits") {
    // Agents hand out this address, and it is opened long after. The history says what became of the idea.
    const panel = named && !spot.open ? "past" : null;
    return c.redirect(addressWith(screen.url, { idea: null, side: null, panel }), 302);
  }
  return c.html(await (it.front ? frontScreen(c.var.work, it, it.front) : emptyScreen(it)));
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
  const { work } = c.var;
  const asked = c.req.param("project")!;
  const name = await projectNamed(work.db, asked);
  const isThere = name !== asked && (await maySeeProject(work, name));
  const { pathname, search } = new URL(c.req.url);
  const [, , , ...inside] = pathname.split("/");
  return isThere ? c.redirect([projectAddress(name), ...inside].join("/") + search, 302) : c.notFound();
}

async function frontScreen(work: Work, it: Around, front: Front): Promise<Html> {
  const { spot, look, mayChange } = it;
  const { shape, marks, above, hasNew, bar, compares, arranging } = viewOf(it, front);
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
  const [milestones, beside = []] = also;
  const gone = (milestones as { name: string }[]).map(({ name }) => name);

  const page = pageShown(shape, filled);
  const scene = (region: Region): Scene => ({ screen, look, region, open, page, answers: mayChange, gone });
  const draw = (region: Region) =>
    arranging ? drawPlaces(shape, filled, scene(region), spot.block) : drawRegion(shape, filled, scene(region), marks);
  const chips = !arranging && chipsOf(shape, filled, scene("centre"));
  // Narrow windows have no left pane in sight, so what is marked there stands in the centre too.
  const left = shape.frame.left?.filter(({ id }) => marks.has(id)) ?? [];
  const marked = drawRegion({ ...shape, frame: { left } }, filled, scene("left"), marks);
  const below = marked && html`<div class="below">${marked}</div>`;
  if (hasNew) work.later("front", () => seeMarked(work.db, look.project, dateNow(screen.clock)));

  return projectScreen(
    { ...it, screen },
    {
      at: "top",
      shape,
      regions: {
        header: draw("header"),
        left: draw("left"),
        centre: html`${chips}${above}${below}${draw("centre")}`,
        right: draw("right"),
        footer: draw("footer"),
      },
      chosen: open
        ? {
            label: open,
            inner: drawPane((beside as PaneRow[])[0], screen, { mayAnswer: mayChange }),
            close: addressWith(screen.url, { open: null }),
          }
        : undefined,
      panel: panel && drawPanel(it, front, (beside as StoredChange[]).map(changeOf)),
      bar,
      arranging,
    },
  );
}

/** The id of the page that stands in the centre. */
function pageShown(shape: Shape, filled: Filled): string | undefined {
  const block = blocksOf(shape).find((placed) => placed.block.show === "page")?.block;
  return block && (filled.get(block.id) as Rows["page"] | undefined)?.[0]?.id;
}
