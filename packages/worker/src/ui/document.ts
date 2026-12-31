import { type Asset, asset } from "./assets.ts";
import frameScript from "./frame.browser.ts?script";
import goingOnScript from "./going-on.browser.ts?script";
import { type Html, html, type Piece } from "./html.ts";
import phrasesScript from "./phrases.browser.ts?script";
import type { Visit } from "./screen.ts";
import siteStyle from "./style/site.css?style";

export const SITE_STYLE = asset("site.css", siteStyle);
export const FRAME_SCRIPT = asset("frame.js", frameScript);
/** In a file of its own, which a browser can keep when a new version of the site changes the others. */
export const PHRASES_SCRIPT = asset("phrases.js", phrasesScript);
/** Leads on from a screen that says `goesOn`. */
export const GOING_ON_SCRIPT = asset("going-on.js", goingOnScript);

export interface Document {
  /** What the browser calls the window. */
  title: string;
  body: Piece;
  /** Of the session of whoever is signed in, for our scripts. */
  csrf?: string | undefined;
  /** Scripts of this screen, besides those that all have. */
  scripts?: readonly Asset[] | undefined;
  /**
   * An address of ours to which the browser goes on by itself, and to the part of it that the address of this screen names
   * after its "#". Only a script can take that along; without one the browser goes to the address as it is.
   */
  goesOn?: string | undefined;
}

/** What stands around every screen of ours. */
export const documentOf = ({ lang, clock }: Visit, { title, body, csrf, scripts = [], goesOn }: Document): Html =>
  html`<!doctype html>
<html lang="${lang}" data-ahead="${clock.ahead}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
${csrf && html`<meta name="csrf" content="${csrf}">`}${goesOn && html`<script src="${GOING_ON_SCRIPT.url}" data-to="${goesOn}"></script><noscript><meta http-equiv="refresh" content="0;url=${goesOn}"></noscript>`}
<title>${title}</title>
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/icon-180.png">
<link rel="stylesheet" href="${SITE_STYLE.url}">
${[FRAME_SCRIPT, PHRASES_SCRIPT, ...scripts].map(({ url }) => html`<script src="${url}" defer></script>`)}
</head>
<body>
${body}
</body>
</html>`;
