import { type Html, html, type Piece } from "../ui/html.ts";
import type { Lang } from "../ui/lang.ts";

export interface FrameDocument {
  /** What our own words in it are written in. */
  lang: Lang;
  title?: string;
  /** Its styles, and libraries from the CDN. */
  head: Piece;
  /** At its end stand its scripts. */
  body: Piece;
}

/** What stands around every document of ours in a frame: a page in Markdown, a PDF, and the two editors. */
export const frameDocument = ({ lang, title, head, body }: FrameDocument): string =>
  String(html`<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${title && html`<title>${title}</title>`}${head}
</head>
<body>
${body}
</body>
</html>`);

/** A file on the CDN, always in the same version: the browser takes it only if this is its hash. */
export interface Library {
  url: string;
  integrity: string;
}
export const scriptFrom = ({ url, integrity }: Library): Html =>
  html`<script src="${url}" integrity="${integrity}" crossorigin="anonymous"></script>`;
export const styleFrom = ({ url, integrity }: Library): Html =>
  html`<link rel="stylesheet" href="${url}" integrity="${integrity}" crossorigin="anonymous">`;
