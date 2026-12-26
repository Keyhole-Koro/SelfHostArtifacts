import type { FrontKind } from "@rolltop/shared";
import { Hono } from "hono";
import { isOwner } from "../access/access.ts";
import { signedIn, stillSignedIn } from "../accounts/session.ts";
import type { AppEnv } from "../core/app.ts";
import { all, first, NOTHING } from "../core/sql.ts";
import { thingLine } from "../fronts/done.ts";
import type { WideLook } from "../fronts/kinds.ts";
import { countQuery } from "../fronts/lists/counts.ts";
import { LISTS } from "../fronts/lists/index.ts";
import { pulseOf, sitePulseQuery } from "../fronts/pulse.ts";
import { placeAddress, type Scene } from "../fronts/scene.ts";
import { spotIn } from "../fronts/spot.ts";
import { pickedFor } from "../fronts/waiting.ts";
import { justSaidQuery } from "../issues/asked.ts";
import { drawPane, paneQuery } from "../issues/pane.ts";
import { html } from "../ui/html.ts";
import { addressWith, screenOf } from "../ui/screen.ts";
import { KIND_WORDS } from "../ui/words.ts";
import { addressNow } from "./before.ts";
import { aroundLists, thereQuery } from "./places.ts";
import { siteScreen } from "./screen.ts";
import { SITE_WORDS } from "./words.ts";

/** All issues and all pages that whoever looks sees: the lists of a project, for all of them at once. */
export const siteLists = new Hono<AppEnv>();

siteLists.get("/:kind{issues|pages}", signedIn, async (c) => {
  const kind = c.req.param("kind") as FrontKind;
  const { work } = c.var;
  const screen = screenOf(c);
  const { url, viewer } = screen;
  // Pages can be in no project: ?project= has those. Any other name leads to the list of that project.
  const loose = kind === "pages" && url.searchParams.get("project") === "";
  const now = loose ? undefined : addressNow(url);
  if (now) return c.redirect(now, 302);

  const spot = spotIn(url, screen.onBoard);
  const { open } = spot;
  const look: WideLook = {
    reader: work,
    project: loose ? null : undefined,
    picked: pickedFor(work.actor, spot.picked),
    text: spot.text,
  };
  const counted = await all(work.db, countQuery(kind, look)!);
  const mayChange = isOwner(work.actor) && viewer.sessionKind === "full";
  const list = LISTS[kind]({
    screen,
    spot,
    look,
    counted,
    mayChange,
    orders: ["new"],
    isBeside: () => false,
  });
  if (spot.part > 1 && (spot.part - 1) * list.size >= list.total)
    return c.redirect(addressWith(url, { page: null }), 302);

  return siteScreen(
    c,
    [thereQuery(work), justSaidQuery(screen), open ? paneQuery(work, undefined, open) : NOTHING, ...list.queries],
    ([[there], [said], pane, ...answers], _, projects) => {
      const t = SITE_WORDS[screen.lang];
      const scene: Scene = { screen, look, region: "centre", open, answers: mayChange, projects };
      const isEmpty = kind === "issues" && there!.issues === null;
      return {
        ...aroundLists(screen, there!, kind),
        title: loose ? t.noProject : KIND_WORDS[screen.lang][kind],
        place: [placeAddress(look, kind), spot.as, spot.part].join(" "),
        scripts: list.scripts,
        centre: isEmpty
          ? html`<section class="block"><h2>${KIND_WORDS[screen.lang].issues}</h2><p class="empty">${t.noIssues}</p></section>`
          : list.draw(answers, scene),
        chosen: open
          ? {
              label: open,
              inner: drawPane(pane, screen, { mayAnswer: mayChange, projects }),
              close: addressWith(screen.url, { open: null }),
            }
          : undefined,
        toast: thingLine(screen, said),
      };
    },
  );
});

/** Whether anything is new on a screen of the whole site that stays open. */
siteLists.get("/pulse", stillSignedIn, async (c) => {
  const { work } = c.var;
  return c.json({ pulse: pulseOf(await first(work.db, sitePulseQuery(work))) });
});
