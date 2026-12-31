import { type Document, documentOf } from "./document.ts";
import { attributes, type Html, html, type Piece } from "./html.ts";
import { type Icon, icon } from "./icons.ts";
import { hueOf, type KnownProject, projectSign, tile } from "./looks.ts";
import { breakable, count, HERE, heading, ideaDot, newsCount } from "./parts.ts";
import { isFolded, type Pane, type Screen } from "./screen.ts";
import { FRAME_WORDS } from "./words.ts";

/** A project at the rail. */
export interface RailProject extends KnownProject {
  /** How many of its issues wait for the owner. */
  waiting: number;
  /** An agent would like to change its screen, which can wait. */
  idea: boolean;
}

export const projectAddress = (name: string): string => `/p/${encodeURIComponent(name)}`;
/** Where all pages of a project are; null: those that are in none. */
export const pagesAddress = (project: string | null): string =>
  project === null ? "/pages?project=" : `${projectAddress(project)}/pages`;
/** Where the owner says what a project is, and who sees it. */
export const settingsAddress = (project: string): string => `/projects/${encodeURIComponent(project)}`;

export interface Frame extends Pick<Document, "title" | "scripts"> {
  /** The place of the rail that this is. */
  at?: "home" | "search" | "notifications" | "settings" | { project: string };
  projects: readonly RailProject[];
  /** All that stands beside the rail: `panes`, or something that a screen draws itself. */
  body: Html;
  /** The bar at the lower edge of a phone, unless it has only the places of the rail. Null: none, as a bar of the screen stands there. */
  dock?: Html | null;
  /** What was just done, with the way to undo it. */
  toast?: Piece;
  /**
   * The words by which the screen notices that something is new, and where it asks for them (frame/fresh.browser.ts).
   * `marks`: the word for what changes much more often, and where the screen asks for that alone (frame/marks.browser.ts).
   */
  pulse?: { now: string; at: string; marks?: { now: string; at: string } };
}

/** A whole screen of ours for somebody who is signed in. */
export function frame(screen: Screen, { title, scripts, at, projects, body, dock, toast, pulse }: Frame): Html {
  const marks =
    pulse &&
    attributes({
      "data-pulse": pulse.now,
      "data-pulse-at": pulse.at,
      "data-marks": pulse.marks?.now,
      "data-marks-at": pulse.marks?.at,
    });
  return documentOf(screen, {
    title,
    scripts,
    csrf: screen.viewer.csrf,
    body: html`<div class="app"${marks}>${at !== "home" && alarmLine(screen)}${rail(screen, at, projects)}${body}${dock === undefined ? dockOf(screen, railPlaces(screen, at)) : dock}${toast}</div>`,
  });
}

/** What cannot wait, in one line over every screen. Home has all of it in full (alarms/band.ts). */
function alarmLine({ viewer: { alarms }, lang, url }: Screen): Piece {
  const [one, ...others] = alarms;
  if (!one || (!others.length && url.pathname === `/issues/${one.key}`)) return null;
  const t = FRAME_WORDS[lang];
  const more = others.length ? t.othersToo(others.length) : one.waits === 1 && t.yourTurn;
  return html`<a class="alarm-line${one.waits ? " yours" : ""}" href="${others.length ? "/" : `/issues/${one.key}`}"><span class="kind">${t.alarms}</span><span class="t">${one.title}</span>${more && html`<span class="also">${more}</span>`}${icon("next", 16)}</a>`;
}

// --- The rail at the left, and what a phone has in its place ---

function rail(screen: Screen, at: Frame["at"], projects: readonly RailProject[]): Html {
  const t = FRAME_WORDS[screen.lang];
  const place = (is: string, href: string, name: Icon, label: string, badge: Piece = null, key?: string) =>
    html`<a href="${href}"${attributes({ "aria-current": at === is && "page", "aria-keyshortcuts": key })}>${icon(name, 24)}<span class="label">${label}</span>${badge}</a>`;
  const open = typeof at === "object" ? at.project : undefined;
  const { unread } = screen.viewer;
  return html`<nav class="rail sheet" id="projects" aria-label="${t.projects}"><a class="grab" href="#" aria-label="${t.close}"></a>${place("home", "/", "home", t.home)}${place("search", "/search", "find", t.search, null, "/")}<hr>
<div class="all">${projects.map(
    (project) =>
      html`<a href="${projectAddress(project.name)}"${attributes({ "aria-current": project.name === open && "page" })}>${tile(project)}<span class="label">${breakable(project.name)}</span>${
        project.idea && ideaDot(screen.lang)
      }${count(project.waiting)}</a>`,
  )}</div>${place("notifications", "/notifications", "bell", t.notifications, newsCount(unread))}${place("settings", "/settings", "settings", t.settings)}</nav>`;
}

/** A place that one can go to from the bar of a phone. */
export interface DockPlace {
  /** Without one it cannot be gone to now, and only keeps the others at their spots. */
  href?: string | undefined;
  icon: Icon;
  label: string;
  waiting?: number;
  idea?: boolean;
  /** How many are only news. */
  news?: number;
  current?: boolean;
  data?: Record<`data-${string}`, string | true | undefined>;
}

export const dockOf = (screen: Screen, places: readonly DockPlace[]): Html =>
  html`<nav class="dock" aria-label="${FRAME_WORDS[screen.lang].dock}">${places.map(
    ({ href, icon: name, label, waiting = 0, idea, news = 0, current, data = {} }) =>
      html`<a${attributes({ href, ...(!href && OFF), ...data, "aria-current": current && "page" })}>${icon(name, 24)}<span>${label}</span>${count(waiting)}${idea && ideaDot(screen.lang)}${newsCount(news)}</a>`,
  )}</nav>`;
const OFF = { role: "link", "aria-disabled": "true" };

/** The way home, and the one to what stands in the left pane, for a phone. */
export const homePlace = ({ lang, viewer }: Screen): DockPlace => ({
  href: "/",
  icon: "home",
  label: FRAME_WORDS[lang].home,
  waiting: viewer.deciding,
});
export const leftPlace = ({ lang }: Screen): DockPlace => ({
  href: "#left",
  icon: "list",
  label: FRAME_WORDS[lang].menu,
});

function railPlaces(screen: Screen, at: Frame["at"]): DockPlace[] {
  const { lang, viewer } = screen;
  const t = FRAME_WORDS[lang];
  return [
    { ...homePlace(screen), current: at === "home" },
    { href: "/search", icon: "find", label: t.search, current: at === "search" },
    {
      href: "/notifications",
      icon: "bell",
      label: t.notifications,
      news: viewer.unread,
      current: at === "notifications",
    },
    { href: "/settings", icon: "settings", label: t.settings, current: at === "settings" },
  ];
}

// --- A header, a footer, and up to three panes between them ---

/** A step on the way from the project to what stands in the centre. The last one is the centre itself, without an address. */
export interface Step {
  label: Piece;
  href?: string;
}

/** A place inside of what the panes are about, such as all issues of a project. */
export interface Place {
  href: string;
  icon: Icon;
  label: string;
  n?: number | undefined;
  /** How many things there wait for the reader. */
  waiting?: number;
  current?: boolean;
}

export interface Panes {
  /** The project that they are about: its colour is that of all data in them. */
  project?: KnownProject | undefined;
  /** What stands at the top. For a project it leads there. */
  heading: Piece;
  /** Where it leads when there is no project, but something that the centre is a part of. */
  headingTo?: string | undefined;
  /** Behind the name of the project: how what stands in the centre is reached from there. */
  trail?: readonly Step[] | undefined;
  /** Beside the heading: a few numbers or links. */
  facts?: Piece;
  /** At the end of the header: buttons. A phone has them in its dock, */
  tools?: Piece;
  /** or in the header as well. */
  keepTools?: boolean;
  places?: readonly Place[];
  /**
   * The left pane is a list of parts, and the centre is one of them: neither can be folded. A phone shows either the
   * list or the part, each as a screen of its own.
   */
  parts?: "list" | "part";
  /** What of its address the centre shows, in a word, if the path does not say it: with another one it begins at its top. */
  place?: string | undefined;
  /** One thing fills the centre from edge to edge, and scrolls by itself. */
  filled?: boolean | undefined;
  left?: Piece;
  /** As a function it says itself where in it the right pane stands while there is no room beside it. */
  centre: Piece | ((below: Piece) => Piece);
  /** Where there is no room for a third pane it stands under the centre: what is in it is drawn twice, so it has no ids. */
  right?: Piece;
  /** In the place of the right pane: what was chosen in a list. */
  chosen?: Beside | undefined;
  /** In the place of the right pane: something to work with, such as the panel for changing the screen. */
  panel?: Beside | undefined;
  /** This screen has a panel where others have a right pane. What the button for that pane is called then, and leads to. */
  opens?: { label: string; href: string } | undefined;
  footer?: Piece;
  /** At the lower edge: that this is not how the screen is, but a proposal, or how it was. */
  mode?: Piece;
  /** What stands in the panes is being moved: all of them are there, and nothing in them leads anywhere. */
  arranging?: boolean | undefined;
  /** Somebody writes in the centre, and has all the room: the panes are folded and stay so. A phone has the tools in the header, and no bar. */
  writing?: boolean | undefined;
  /** The panes that are folded unless the reader says otherwise. */
  folded?: readonly Pane[];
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
  const { project, trail = [], places = [], left, centre, parts, panel, opens, folded = [] } = all;
  const { arranging = false, writing = false } = all;
  const chosen = panel ? undefined : all.chosen;
  const right = chosen?.inner ?? all.right;
  const below = all.right && !chosen && !arranging ? html`<div class="below">${all.right}</div>` : null;
  const hasLeft = !!left;
  // What was typed or opened in a pane goes along to the next screen as long as the pane is about the same.
  const here = screen.url.pathname;
  const folds = (pane: Pane) => !arranging && !parts && (writing || isFolded(screen, pane, folded));
  const classes = [
    "proj",
    arranging && "arranging",
    writing && "writing",
    parts && "listed",
    parts === "list" && "at-list",
    hasLeft && "has-left",
    right && !panel && "has-right",
    panel && "has-panel",
    hasLeft && folds("left") && "folded-left",
    // In a narrower window, where it stands beside the centre alone: what is chosen there, or a panel, has that room.
    hasLeft && !arranging && !parts && !writing && !all.chosen && !panel && screen.leftStays && "stays-left",
    // What was chosen is shown, whatever was folded before.
    right && !chosen && folds("right") && "folded-right",
  ];
  const grab = (href: string) => html`<a class="grab" href="${href}" aria-label="${t.close}"></a>`;
  const toggle = (pane: Pane, label: string, off: boolean) =>
    html`<a class="tool" href="#${pane}" role="button" data-pane="${pane}" aria-label="${label}" aria-expanded="${String(!off && !folds(pane))}"${attributes({ "aria-disabled": off && "true" })}>${icon(pane)}</a>`;
  const name = trail.length ? html`<span>${all.heading}</span>` : heading(all.heading);
  return html`<div class="${classes.filter(Boolean).join(" ")}"${project && attributes({ "data-project": project.name, style: `--h:${hueOf(project)}` })}>
<header class="head"><div class="line">${
    project
      ? html`<a class="name" href="${projectAddress(project.name)}" data-choose-project>${tile(project, 19)}${name}${icon("down", 18)}</a>`
      : all.headingTo
        ? html`<a class="name" href="${all.headingTo}">${projectSign([], null)}${name}</a>`
        : name
  }${places.length ? html`<nav class="tabs" aria-label="${t.places}">${places.map(tab)}</nav>` : null}${trail.length ? html`<nav class="trail" aria-label="${t.trail}">${trail.map(step)}</nav>` : null}${all.facts ? html`<div class="facts" data-region="header">${all.facts}</div>` : null}</div><div class="acts${all.keepTools || writing ? " kept" : ""}">${all.tools}${
    hasLeft && !arranging && !writing && !parts && toggle("left", t.leftPane, false)
  }${
    opens
      ? html`<a class="tool" href="${panel?.close ?? opens.href}" data-panel aria-label="${opens.label}" aria-expanded="${String(!!panel)}">${icon("right")}</a>`
      : (all.right || project) && !panel && !arranging && !writing && toggle("right", t.rightPane, !right)
  }</div></header>
${
  hasLeft || places.length
    ? html`<aside class="pane left${arranging || parts ? "" : " sheet"}" id="left" data-region="left"${attributes({ "data-about": project?.name })} aria-label="${t.leftPane}">${arranging || parts ? null : grab("#")}${
        places.length ? html`<nav class="places" aria-label="${t.places}">${places.map(placeRow)}</nav>` : null
      }${left}</aside>`
    : null
}<main class="pane centre${all.filled ? " filled" : ""}" aria-labelledby="${HERE}" data-region="centre" data-about="${here}"${attributes({ "data-place": all.place })}>${typeof centre === "function" ? centre(below) : [centre, below]}</main>${
    right && !panel
      ? html`<aside class="pane right${chosen ? " sheet chosen" : ""}" id="right" data-region="right" data-about="${chosen?.label ?? here}" aria-label="${chosen?.label ?? t.rightPane}">${chosen && grab(chosen.close)}${right}</aside>`
      : null
  }${panel ? html`<section class="panel sheet" data-region="panel" aria-label="${panel.label}">${grab(panel.close)}${panel.inner}</section>` : null}${
    all.footer ? html`<footer class="foot" data-region="footer">${all.footer}</footer>` : null
  }${all.mode}<a class="shade" href="${(panel ?? chosen)?.close ?? "#"}" tabindex="-1" aria-label="${t.close}"></a></div>`;
}

const step = ({ href, label }: Step): Html =>
  href ? html`${icon("next", 14)}<a href="${href}">${label}</a>` : html`${icon("next", 14)}${heading(label)}`;

const tab = ({ href, label, n, waiting = 0, current }: Place): Html =>
  html`<a class="tab" href="${href}"${attributes({ "aria-current": current && "page" })}>${label}${n === undefined ? null : html`<span class="m">${n}</span>`}${count(waiting)}</a>`;

const placeRow = ({ href, icon: name, label, n, waiting = 0, current }: Place): Html =>
  html`<a class="row" href="${href}"${attributes({ "aria-current": current && "page" })}><span class="ic">${icon(name, 18)}</span><span class="t">${label}</span>${n === undefined ? null : html`<span class="m">${n}</span>`}${count(waiting)}</a>`;
