import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import type { AppEnv, Viewer } from "../core/app.ts";
import { AHEAD_COOKIE, FOLDED_COOKIE } from "./cookies.ts";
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
  /** The panes that they folded or unfolded in this browser. */
  folded: Partial<Record<Pane, boolean>>;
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

export const screenOf = (c: Context<AppEnv>): Screen => ({
  ...visitOf(c),
  viewer: c.var.viewer,
  folded: foldedIn(getCookie(c, FOLDED_COOKIE) ?? ""),
});

/** "left:1,right:0" says that the left pane is folded and the right one is not, whatever a front says. */
function foldedIn(cookie: string): Screen["folded"] {
  const said = cookie.split(",").map((one) => one.split(":") as [Pane, string]);
  return Object.fromEntries(
    said.filter(([pane]) => pane === "left" || pane === "right").map(([pane, is]) => [pane, is === "1"]),
  );
}

/** Tells a screen what was just done, for a line that says so. No other address on that screen takes it along. */
export const DID = "did";

/** The address that they are at with some words of its query changed; null and "" take one away. */
export function addressWith(url: URL, changes: Readonly<Record<string, string | number | null | undefined>>): string {
  const query = new URLSearchParams(url.search);
  query.delete(DID);
  for (const [name, value] of Object.entries(changes)) {
    if (value === null || value === undefined || value === "") query.delete(name);
    else query.set(name, String(value));
  }
  return query.size ? `${url.pathname}?${query}` : url.pathname;
}
