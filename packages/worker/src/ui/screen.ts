import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import type { AppEnv, Viewer } from "../core/app.ts";
import { AHEAD_COOKIE, foldedCookie, issuesCookie } from "./cookies.ts";
import { type Lang, langOf } from "./lang.ts";
import type { Clock } from "./when.ts";

export type Pane = "left" | "right";

/** Somebody at an address of ours, signed in or not. */
export interface Visit {
  lang: Lang;
  clock: Clock;
  /** The address that they are at. */
  url: URL;
}

/** Who looks at a screen of ours, where, and how they want it. Whatever draws a part of one takes this. */
export interface Screen extends Visit {
  viewer: Viewer;
  /** The panes that they folded or unfolded in this browser, where this screen is. */
  folded: Partial<Record<Pane, boolean>>;
  /** The issues here were on a board when they chose between that and the list the last time, in this browser. */
  onBoard: boolean;
}

export function visitOf(c: Context<AppEnv>): Visit {
  const lang = langOf(c.req.header("accept-language"));
  const ahead = Number(getCookie(c, AHEAD_COOKIE) ?? 0);
  return {
    lang,
    clock: { now: Date.now(), ahead: Math.abs(ahead) <= 14 * 60 ? ahead : 0, lang },
    url: new URL(c.req.url),
  };
}

export const screenOf = (c: Context<AppEnv>, project = ""): Screen => ({
  ...visitOf(c),
  viewer: c.var.viewer,
  folded: foldedIn(getCookie(c, foldedCookie(project)) ?? ""),
  onBoard: getCookie(c, issuesCookie(project)) === "board",
});

/** "left:1,right:0" says that the left pane is folded and the right one is not, whatever a front says. */
function foldedIn(cookie: string): Screen["folded"] {
  const said = cookie.split(",").map((one) => one.split(":") as [Pane, string]);
  return Object.fromEntries(
    said.filter(([pane]) => pane === "left" || pane === "right").map(([pane, is]) => [pane, is === "1"]),
  );
}

/** Whether a pane is folded: as they left it in this browser, or else as the screen has it by itself. */
export const isFolded = ({ folded }: Pick<Screen, "folded">, pane: Pane, byItself: readonly Pane[] = []): boolean =>
  folded[pane] ?? byItself.includes(pane);

type Changes = Readonly<Record<string, string | number | null | undefined>>;

/** Tells a screen what was just done, for a line that says so. No other address on that screen takes it along. */
const DID = "did";

/**
 * The address that they are at, for when something is done: the screen says so then. The word bears the tag of the session,
 * so that a link from somewhere else cannot have the site say that something was done.
 */
export const addressAfter = (
  { url, viewer }: Pick<Screen, "url" | "viewer">,
  done: string,
  about: string | number = "",
  changes: Changes = {},
): string => addressWith(url, { ...changes, [DID]: [viewer.tag, done, about].filter((word) => word !== "").join(".") });

/** What was just done, and about what, if this session's own form led here. */
export function justDone({ url, viewer }: Pick<Screen, "url" | "viewer">): { what: string; about: string } | undefined {
  const [tag, what, ...about] = (url.searchParams.get(DID) ?? "").split(".");
  return tag === viewer.tag && what ? { what, about: about.join(".") } : undefined;
}

/** The address that they are at with some words of its query changed; null and "" take one away. */
export function addressWith(url: URL, changes: Changes): string {
  const query = new URLSearchParams(url.search);
  query.delete(DID);
  for (const [name, value] of Object.entries(changes)) {
    if (value === null || value === undefined || value === "") query.delete(name);
    else query.set(name, String(value));
  }
  return query.size ? `${url.pathname}?${query}` : url.pathname;
}
