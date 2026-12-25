import { type Asset, asset } from "./assets.ts";
import frameScript from "./frame.browser.ts?script";
import { type Html, html, type Piece } from "./html.ts";
import phrasesScript from "./phrases.browser.ts?script";
import type { Visit } from "./screen.ts";
import siteStyle from "./style/site.css?style";

export const SITE_STYLE = asset("site.css", siteStyle);
export const FRAME_SCRIPT = asset("frame.js", frameScript);
/** In a file of its own, which a browser can keep when a new version of the site changes the others. */
export const PHRASES_SCRIPT = asset("phrases.js", phrasesScript);

export interface Document {
  /** What the browser calls the window. */
  title: string;
  body: Piece;
  /** Of the session of whoever is signed in, for our scripts. */
  csrf?: string | undefined;
  /** Scripts of this screen, besides those that all have. */
  scripts?: readonly Asset[] | undefined;
  /** An address of ours to which the browser goes on by itself. */
  goesOn?: string | undefined;
}

/** What stands around every screen of ours. */
export const documentOf = ({ lang, clock }: Visit, { title, body, csrf, scripts = [], goesOn }: Document): Html =>
  html`<!doctype html>
<html lang="${lang}" data-ahead="${clock.ahead}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
${csrf && html`<meta name="csrf" content="${csrf}">`}${goesOn && html`<meta http-equiv="refresh" content="0;url=${goesOn}">`}
<title>${title}</title>
<link rel="stylesheet" href="${SITE_STYLE.url}">
${[FRAME_SCRIPT, PHRASES_SCRIPT, ...scripts].map(({ url }) => html`<script src="${url}" defer></script>`)}
</head>
<body>
${body}
</body>
</html>`;
