import type { Region, Shape } from "@codesk/shared";
import type { Asset } from "../ui/assets.ts";
import { asset } from "../ui/assets.ts";
import {
  type Beside,
  type DockPlace,
  dockOf,
  type Frame,
  frame,
  homePlace,
  leftPlace,
  type Panes,
  panes,
  projectAddress,
  type Step,
} from "../ui/frame.ts";
import { attributes, type Html, html, type Piece } from "../ui/html.ts";
import { icon } from "../ui/icons.ts";
import { ideaDot } from "../ui/parts.ts";
import { addressWith } from "../ui/screen.ts";
import { FRAME_WORDS, KIND_WORDS } from "../ui/words.ts";
import type { Around } from "./around.ts";
import arrangeScript from "./arrange.browser.ts?script";
import { doneLine } from "./done.ts";
import { placeIn, placesOf } from "./regions.ts";
import type { At } from "./scene.ts";

/** For whoever can arrange blocks. */
export const ARRANGE_SCRIPT: Asset = asset("arrange.js", arrangeScript);

/** What stands on one of the screens of a project. */
export interface Drawn {
  /** The place inside the project that it is, or in which it is. */
  at: At;
  /** What it is called, if it is one thing of that place: a page, an issue. */
  title?: string | undefined;
  /** How that is reached from the project. */
  trail?: readonly Step[] | undefined;
  /** What can be done with it, at the end of the header. Without it: the way to change the screen. */
  tools?: Piece;
  /** Before that: the way to the questions that wait, for when the pane with them is out of sight. */
  toAsked?: Piece;
  /** The same for a phone, which has it at the lower edge, beside the ways out. */
  acts?: readonly DockPlace[] | undefined;
  place?: Panes["place"];
  filled?: Panes["filled"];
  shape: Shape;
  regions: Partial<Record<Exclude<Region, "centre">, Piece>> & { centre?: Panes["centre"] };
  chosen?: Beside | undefined;
  panel?: Beside | undefined;
  opens?: Panes["opens"];
  bar?: Html | undefined;
  arranging?: boolean | undefined;
  writing?: Panes["writing"];
  /** The line that says what was just done, if this screen has its own words for it. */
  toast?: Piece;
  /** The words by which it notices that something is new, if they are more than those of its project. */
  pulse?: Frame["pulse"];
  scripts?: Frame["scripts"];
}

/** What all screens of a project have in common: the rail, its header, the ways inside, and the bar of a phone. */
export function projectScreen(it: Around, drawn: Drawn): Html {
  const { screen, mayChange } = it;
  const { at, title, trail, tools, shape, regions, chosen, panel, bar, arranging, writing } = drawn;
  // An idea can also be another sign or colour, which shows wherever the project is named.
  const project = it.front ? { ...it.project, look: shape.look } : it.project;
  const projects = it.projects.map((one) => (one.name === project.name ? project : one));
  const all: Panes = {
    project,
    heading: project.name,
    trail,
    facts: trail ? null : regions.header,
    tools: [drawn.toAsked, tools ?? (mayChange && it.front && !bar && changeButton(it, at))],
    places: arranging ? [] : placesOf(it, shape, at, !!trail),
    place: drawn.place,
    filled: drawn.filled,
    left: regions.left,
    centre: regions.centre,
    right: regions.right,
    chosen,
    panel,
    opens: drawn.opens,
    footer: regions.footer,
    mode: bar,
    arranging,
    writing,
    folded: shape.folded ?? [],
  };
  const { lang } = screen;
  const called =
    title ??
    (at === "issues" || at === "pages"
      ? KIND_WORDS[lang][at]
      : at === "top"
        ? undefined
        : placeIn(it, shape, at).label);
  return frame(screen, {
    title: [called, project.name, screen.url.host].filter(Boolean).join(" – "),
    at: { project: project.name },
    projects,
    body: panes(screen, all),
    dock:
      bar || writing
        ? null
        : dockOf(
            screen,
            trail || at === "review" || at === "try" || at === "sprint" ? dockInside(it, drawn) : dockPlaces(it, drawn),
          ),
    toast: drawn.toast ?? doneLine(it),
    pulse: writing ? undefined : { ...(drawn.pulse ?? pulseOn(it)), marks: it.marks },
    scripts: arranging ? [ARRANGE_SCRIPT] : drawn.scripts,
  });
}

const pulseOn = ({ project, pulse }: Around) => ({ now: pulse, at: `${projectAddress(project.name)}/pulse` });

const hasIdea = ({ open }: Around): boolean => open.some(({ state }) => state === "waits");

/** Only the top can be changed. From a list, whoever wants to is led there. */
const toChange = ({ screen, project }: Around, at: Drawn["at"], also: { open?: null } = {}): string =>
  at === "top"
    ? addressWith(screen.url, { panel: "ask", say: null, ...also })
    : `${projectAddress(project.name)}?panel=ask`;

function changeButton(it: Around, at: Drawn["at"]): Html {
  const { screen, spot } = it;
  const t = FRAME_WORDS[screen.lang];
  const href = spot.panel ? addressWith(screen.url, { panel: null, say: null }) : toChange(it, at);
  return html`<a class="tool text" href="${href}"${attributes({ "aria-expanded": spot.panel && "true" })}>${icon("blocks", 20)}${t.change}${!spot.panel && hasIdea(it) && ideaDot(screen.lang)}</a>`;
}

/**
 * At the lower edge of a phone: the same places at the same spots in every project, for the thumb. Home and what stands
 * at the left come first, on every screen of the site that has them: whoever goes from page to page by the second of
 * them finds it where it was.
 */
function dockPlaces(it: Around, { at, shape }: Drawn): DockPlace[] {
  const { screen, mayChange, front, there, keepsIssues } = it;
  const hasOnlyPages = !keepsIssues || (there.pages > 0 && !front?.hasIssues);
  const places = ["top", hasOnlyPages ? "pages" : "issues"] as const;
  return [
    homePlace(screen),
    leftPlace(screen),
    ...places.map((to) => ({ ...placeIn(it, shape, to), current: at === to })),
    ...(mayChange
      ? [
          {
            href: front && toChange(it, at, { open: null }),
            icon: "blocks" as const,
            label: FRAME_WORDS[screen.lang].screen,
            idea: hasIdea(it),
          },
        ]
      : []),
  ];
}

/**
 * The same where one thing of the project stands, or one after the other: home, all else at the left, the list that it is
 * in, and what one does.
 */
function dockInside(it: Around, { at, shape, acts = [] }: Drawn): DockPlace[] {
  return [
    homePlace(it.screen),
    leftPlace(it.screen),
    // There is room for five. The list stands also at the left.
    ...(acts.length < 3 ? [{ ...placeIn(it, shape, at), current: true }] : []),
    ...acts,
  ];
}
