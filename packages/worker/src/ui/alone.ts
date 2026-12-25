import { type Document, documentOf } from "./document.ts";
import { type Html, html, type Piece } from "./html.ts";
import { icon } from "./icons.ts";
import { title } from "./parts.ts";
import type { Visit } from "./screen.ts";

export interface Alone extends Pick<Document, "csrf" | "scripts" | "goesOn"> {
  heading: string;
  /** What stands under it, on the same sheet. */
  inner: Piece;
  /** Under the sheet, small: what only few need. */
  under?: Piece;
}

/**
 * A screen with one thing on it, for whoever is not inside the site: who signs in, has an invite or a secret to read, or
 * is at an address where nothing is. It says whose site it is, and leads nowhere by itself.
 */
export const aloneScreen = (visit: Visit, { heading, inner, under, ...more }: Alone): Html =>
  documentOf(visit, {
    ...more,
    title: `${heading} – ${visit.url.host}`,
    body: html`<main class="alone${more.goesOn && " late"}"><p class="where">${icon("front", 18)}${visit.url.host}</p><section class="paper"><h1>${title(heading)}</h1>${inner}</section>${under && html`<div class="soft">${under}</div>`}</main>`,
  });
