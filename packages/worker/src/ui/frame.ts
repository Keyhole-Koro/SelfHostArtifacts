import { type Asset, asset } from "./assets.ts";
import frameScript from "./frame.browser.ts?script";
import { attributes, type Html, html, type Piece } from "./html.ts";
import { type Icon, icon } from "./icons.ts";
import { hueOf, type KnownProject, tile } from "./looks.ts";
import { breakable, count, newsCount } from "./parts.ts";
import phrasesScript from "./phrases.browser.ts?script";
import type { Screen } from "./screen.ts";
import siteStyle from "./style/site.css?style";
import { FRAME_WORDS } from "./words.ts";

export const SITE_STYLE = asset("site.css", siteStyle);
export const FRAME_SCRIPT = asset("frame.js", frameScript);
/** In a file of its own, which a browser can keep when a new version of the site changes the others. */
export const PHRASES_SCRIPT = asset("phrases.js", phrasesScript);

/** A project at the rail, with how many of its issues wait for the owner. */
export interface RailProject extends KnownProject {
  waiting: number;
}

export const projectAddress = (name: string): string => `/p/${encodeURIComponent(name)}`;

export interface Frame {
  /** What the browser calls the window. */
  title: string;
  /** The place of the rail that this is. */
  at?: "home" | "search" | "notifications" | "settings" | { project: string };
  projects: readonly RailProject[];
  /** All that stands beside the rail: `panes`, or something that a screen draws itself. */
  body: Html;
  /** The bar at the lower edge of a phone, unless it has only the places of the rail. Null: none, as a bar of the screen stands there. */
  dock?: Html | null;
  /** What was just done, with the way to undo it. */
  toast?: Piece;
  /** The words by which the screen notices that something is new, and where it asks for them (frame/fresh.browser.ts). */
  pulse?: { now: string; at: string };
  /** Scripts of this screen, besides the one of the frame. */
  scripts?: readonly Asset[];
}

/** A whole screen of ours for somebody who is signed in. */
export function frame(screen: Screen, { title, at, projects, body, dock, toast, pulse, scripts = [] }: Frame): Html {
  const { viewer, lang, clock } = screen;
  return html`<!doctype html>
<html lang="${lang}" data-ahead="${clock.ahead}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="csrf" content="${viewer.csrf}">
<title>${title}</title>
<link rel="stylesheet" href="${SITE_STYLE.url}">
${[FRAME_SCRIPT, PHRASES_SCRIPT, ...scripts].map(({ url }) => html`<script src="${url}" defer></script>`)}
</head>
<body>
<div class="app"${pulse && attributes({ "data-pulse": pulse.now, "data-pulse-at": pulse.at })}>${rail(screen, at, projects)}${body}${dock === undefined ? dockOf(screen, railPlaces(screen, at)) : dock}${toast}</div>
</body>
</html>`;
}

// --- The rail at the left, and what a phone has in its place ---

function rail(screen: Screen, at: Frame["at"], projects: readonly RailProject[]): Html {
  const t = FRAME_WORDS[screen.lang];
  const place = (is: string, href: string, name: Icon, label: string, badge: Piece = null) =>
    html`<a href="${href}"${attributes({ "aria-current": at === is && "page" })}>${icon(name, 24)}<span class="label">${label}</span>${badge}</a>`;
  const open = typeof at === "object" ? at.project : undefined;
  const { unread } = screen.viewer;
  return html`<nav class="rail sheet" id="projects" aria-label="${t.projects}"><a class="grab" href="#" aria-label="${t.close}"></a>${place("home", "/", "home", t.home)}${place("search", "/search", "find", t.search)}<hr>
<div class="all">${projects.map(
    (project) =>
      html`<a href="${projectAddress(project.name)}"${attributes({ "aria-current": project.name === open && "page" })}>${tile(project)}<span class="label">${breakable(project.name)}</span>${count(project.waiting)}</a>`,
  )}</div>${place("notifications", "/notifications", "bell", t.notifications, newsCount(unread))}${place("settings", "/settings", "settings", t.settings)}</nav>`;
}

/** A place that one can go to from the bar of a phone. */
export interface DockPlace {
  href: string;
  icon: Icon;
  label: string;
  waiting?: number;
  /** How many are only news. */
  news?: number;
  current?: boolean;
  data?: Record<`data-${string}`, string | true | undefined>;
}

export const dockOf = (screen: Screen, places: readonly DockPlace[]): Html =>
  html`<nav class="dock" aria-label="${FRAME_WORDS[screen.lang].menu}">${places.map(
    ({ href, icon: name, label, waiting = 0, news = 0, current, data = {} }) =>
      html`<a href="${href}"${attributes({ ...data, "aria-current": current && "page" })}>${icon(name, 24)}<span>${label}</span>${count(waiting)}${newsCount(news)}</a>`,
  )}</nav>`;

function railPlaces({ lang, viewer }: Screen, at: Frame["at"]): DockPlace[] {
  const t = FRAME_WORDS[lang];
  return [
    { href: "/", icon: "home", label: t.home, waiting: viewer.deciding, current: at === "home" },
    { href: "/search", icon: "find", label: t.search, current: at === "search" },
    { href: "/notifications", icon: "bell", label: t.notifications, news: viewer.unread, current: at === "notifications" },
    { href: "/settings", icon: "settings", label: t.settings, current: at === "settings" },
  ];
}

// --- A header, a footer, and up to three panes between them ---

/** A place inside of what the panes are about, such as all issues of a project. */
export interface Place {
  href: string;
  icon: Icon;
  label: string;
  n?: number;
  current?: boolean;
}

export interface Panes {
  /** The project that they are about: its colour is that of all data in them. */
  project?: KnownProject | undefined;
  /** What stands at the top. For a project it leads there. */
  heading: Piece;
  /** Beside the heading: a few numbers or links. */
  facts?: Piece;
  /** At the end of the header: buttons. */
  tools?: Piece;
  places?: readonly Place[];
  /** What the centre is about, in a word: with another one it begins at its top. */
  place?: string;
  left?: Piece;
  centre: Piece;
  /** Where there is no room for a third pane it stands under the centre. */
  right?: Piece;
  /** In the place of the right pane: what was chosen in a list. */
  chosen?: Beside | undefined;
  /** In the place of the right pane: something to work with, such as the panel for changing the screen. */
  panel?: Beside | undefined;
  footer?: Piece;
  /** At the lower edge: that this is not how the screen is, but a proposal, or how it was. */
  mode?: Piece;
  /** What stands in the panes is being moved: all of them are there, and nothing in them leads anywhere. */
  arranging?: boolean | undefined;
  /** The panes that are folded unless the reader says otherwise. */
  folded?: readonly ("left" | "right")[];
}

/** What stands beside the centre for a while. On a phone it comes up as a sheet. */
export interface Beside {
  /** What it is, for whoever hears it. */
  label: string;
  inner: Piece;
  /** The address without it. */
  close: string;
}

export function panes(screen: Screen, all: Panes): Html {
  const t = FRAME_WORDS[screen.lang];
  const { project, places = [], left, panel, arranging = false, folded = [] } = all;
  const chosen = panel ? undefined : all.chosen;
  const right = chosen?.inner ?? all.right;
  const hasLeft = !!left;
  const folds = (pane: "left" | "right") => !arranging && (screen.folded[pane] ?? folded.includes(pane));
  const classes = [
    "proj",
    arranging && "arranging",
    hasLeft && "has-left",
    right && !panel && "has-right",
    panel && "has-panel",
    hasLeft && folds("left") && "folded-left",
    // What was chosen is shown, whatever was folded before.
    right && !chosen && folds("right") && "folded-right",
  ];
  const grab = (href: string) => html`<a class="grab" href="${href}" aria-label="${t.close}"></a>`;
  const toggle = (pane: "left" | "right", label: string, off: boolean) =>
    html`<a class="tool" href="#${pane}" role="button" data-pane="${pane}" aria-label="${label}" aria-expanded="${String(!off && !folds(pane))}"${attributes({ "aria-disabled": off && "true" })}>${icon(pane)}</a>`;
  return html`<div class="${classes.filter(Boolean).join(" ")}"${project ? html` style="--h:${hueOf(project)}"` : null}>
<header class="head"><div class="line">${
    project
      ? html`<a class="name" href="${projectAddress(project.name)}" data-choose-project>${tile(project, 19)}<h1>${all.heading}</h1>${icon("down", 18)}</a>`
      : html`<h1>${all.heading}</h1>`
  }${all.facts ? html`<div class="facts" data-region="header">${all.facts}</div>` : null}</div><div class="acts">${all.tools}${
    hasLeft && !arranging && toggle("left", t.leftPane, false)
  }${(all.right || project) && !panel && !arranging && toggle("right", t.rightPane, !right)}</div></header>
${places.length ? html`<nav class="tabs" aria-label="${t.places}">${places.map(tab)}</nav>` : null}${
  hasLeft || places.length
    ? html`<aside class="pane left${arranging ? "" : " sheet"}" id="left" data-region="left" aria-label="${t.leftPane}">${arranging ? null : grab("#")}${
        places.length ? html`<nav class="places" aria-label="${t.places}">${places.map(placeRow)}</nav>` : null
      }${left}</aside>`
    : null
}<main class="pane centre" data-region="centre"${attributes({ "data-place": all.place })}>${all.centre}${all.right && !chosen && !arranging ? html`<div class="below">${all.right}</div>` : null}</main>${
    right && !panel
      ? html`<aside class="pane right${chosen ? " sheet chosen" : ""}" id="right" data-region="right" aria-label="${chosen?.label ?? t.rightPane}">${chosen && grab(chosen.close)}${right}</aside>`
      : null
  }${panel ? html`<section class="panel sheet" data-region="panel" aria-label="${panel.label}">${grab(panel.close)}${panel.inner}</section>` : null}${
    all.footer ? html`<footer class="foot" data-region="footer">${all.footer}</footer>` : null
  }${all.mode}<a class="shade" href="${(panel ?? chosen)?.close ?? "#"}" tabindex="-1" aria-label="${t.close}"></a></div>`;
}

const tab = ({ href, label, n, current }: Place): Html =>
  html`<a class="tab" href="${href}"${attributes({ "aria-current": current && "page" })}>${label}${n === undefined ? null : html`<span class="m">${n}</span>`}</a>`;

const placeRow = ({ href, icon: name, label, n, current }: Place): Html =>
  html`<a class="row" href="${href}"${attributes({ "aria-current": current && "page" })}><span class="ic">${icon(name, 18)}</span><span class="t">${label}</span>${n === undefined ? null : html`<span class="m">${n}</span>`}</a>`;
