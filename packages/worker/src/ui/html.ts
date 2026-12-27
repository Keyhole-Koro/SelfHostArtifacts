import { html as template, raw as trusted } from "hono/html";
import type { HtmlEscapedString } from "hono/utils/html";

/** Markup that can be sent as it is: `html` made it and escaped what was put into it, or it is text of our own (`raw`). */
export type Html = HtmlEscapedString;

/** What can stand in a template. For false, null and undefined nothing is shown. */
export type Piece = Html | string | number | false | null | undefined | readonly Piece[];

/**
 * Markup with values in it: html`<b>${name}</b>`. Every value is escaped, so it can also stand in an attribute, between
 * quotes. All that the site shows is written with it: that takes a third of the time that JSX takes, and a request has 10 ms.
 */
export const html = template as (strings: TemplateStringsArray, ...pieces: Piece[]) => Html;

/** Text of our own as markup. Never for anything that came from somewhere else. */
export const raw = trusted as (markup: string) => Html;

/** Attributes that are not always there: false, null and undefined leave one out, true gives it without a value. */
export function attributes(all: Readonly<Record<string, string | number | boolean | null | undefined>>): Piece {
  return Object.entries(all).map(([name, value]) => {
    if (value === false || value === null || value === undefined) return undefined;
    return value === true ? raw(` ${name}`) : html`${raw(` ${name}`)}="${value}"`;
  });
}
