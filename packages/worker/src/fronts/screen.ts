import type { FrontKind, Region, Shape } from "@artifact/shared";
import type { Asset } from "../ui/assets.ts";
import { asset } from "../ui/assets.ts";
import { type Beside, type DockPlace, dockOf, frame, type Panes, panes } from "../ui/frame.ts";
import { attributes, type Html, html, type Piece } from "../ui/html.ts";
import { icon } from "../ui/icons.ts";
import { count } from "../ui/parts.ts";
import { addressWith } from "../ui/screen.ts";
import { FRAME_WORDS } from "../ui/words.ts";
import type { Around } from "./around.ts";
import arrangeScript from "./arrange.browser.ts?script";
import { doneLine } from "./done.ts";
import { placesOf } from "./regions.ts";
import { FRONT_WORDS } from "./words.ts";

/** For whoever can arrange blocks. */
export const ARRANGE_SCRIPT: Asset = asset("arrange.js", arrangeScript);

/** What stands on one of the screens of a project. */
export interface Drawn {
  /** The place inside the project that it is. */
  at: "top" | FrontKind;
  shape: Shape;
  regions: Partial<Record<Region, Piece>>;
  chosen?: Beside | undefined;
  panel?: Beside | undefined;
  bar?: Html | undefined;
  arranging?: boolean | undefined;
}

/** What all screens of a project have in common: the rail, its header, the ways inside, and the bar of a phone. */
export function projectScreen(it: Around, drawn: Drawn): Html {
  const { screen, there, mayChange } = it;
  const { at, shape, regions, chosen, panel, bar, arranging } = drawn;
  // An idea can also be another sign or colour, which shows wherever the project is named.
  const project = { ...it.project, look: shape.look };
  const projects = it.projects.map((one) => (one.name === project.name ? project : one));
  const all: Panes = {
    project,
    heading: project.name,
    facts: regions.header,
    tools: mayChange && !bar ? changeButton(it) : null,
    places: arranging ? [] : placesOf(project.name, shape, there, at, screen.lang),
    place: at,
    left: regions.left,
    centre: regions.centre,
    right: regions.right,
    chosen,
    panel,
    footer: regions.footer,
    mode: bar,
    arranging,
    folded: shape.folded ?? [],
  };
  return frame(screen, {
    title: `${project.name} – ${screen.url.host}`,
    at: { project: project.name },
    projects,
    body: panes(screen, all),
    dock: bar ? null : dockOf(screen, dockPlaces(it, all)),
    toast: doneLine(it),
    scripts: mayChange ? [ARRANGE_SCRIPT] : [],
  });
}

const waitsForAWord = ({ open }: Around): number => open.filter(({ state }) => state === "waits").length;

function changeButton(it: Around): Html {
  const { screen, spot } = it;
  const t = FRAME_WORDS[screen.lang];
  const href = addressWith(screen.url, { panel: spot.panel ? null : "ask", say: null });
  return html`<a class="tool text" href="${href}"${attributes({ "aria-expanded": spot.panel && "true" })}>${icon("front", 20)}${t.change}${!spot.panel && count(waitsForAWord(it))}</a>`;
}

/** At the lower edge of a phone: home, the first places, all else at the left, and changing the screen. */
function dockPlaces(it: Around, { places = [], left }: Panes): DockPlace[] {
  const { screen, mayChange } = it;
  const t = FRAME_WORDS[screen.lang];
  const more = !!left || places.length > 3;
  const change = addressWith(screen.url, { panel: "ask", open: null, say: null });
  return [
    { href: "/", icon: "home", label: t.home, waiting: screen.viewer.deciding },
    ...places.slice(0, more ? 2 : 3),
    ...(more ? [{ href: "#left", icon: "list" as const, label: t.more }] : []),
    ...(mayChange ? [{ href: change, icon: "front" as const, label: t.changeShort, waiting: waitsForAWord(it) }] : []),
  ];
}

/** A project in which there is nothing. It says how the first thing comes there. */
export function emptyScreen({ screen, project, projects }: Around): Html {
  const t = FRONT_WORDS[screen.lang];
  return frame(screen, {
    title: `${project.name} – ${screen.url.host}`,
    at: { project: project.name },
    projects,
    body: panes(screen, {
      project,
      heading: project.name,
      centre: html`<section class="block"><h2>${t.emptyTitle}</h2><p class="soft">${t.emptySay}</p></section>`,
    }),
  });
}
