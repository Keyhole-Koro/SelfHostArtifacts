import { field } from "./forms.ts";
import { attributes, type Html, html, type Piece } from "./html.ts";
import { type Icon, icon } from "./icons.ts";
import { form, row, title } from "./parts.ts";
import type { Screen } from "./screen.ts";

// What is known of one thing, an issue or a page: its values, and what it belongs together with.

/** Rows under a small heading; nothing where there are none. */
export const part = (heading: Piece, rows: readonly Piece[], after?: Piece): Piece =>
  (rows.length > 0 || !!after) &&
  html`<div class="part"><h3>${heading}</h3>${rows.length > 0 && html`<div class="rows">${rows}</div>`}${after}</div>`;

/** Names with their values. What has none is left out; nothing where none has. */
export function props(all: readonly (readonly [label: string, value: Piece])[], more = ""): Piece {
  const known = all.filter(([, value]) => value);
  return (
    known.length > 0 &&
    html`<dl class="props${more}">${known.map(([label, value]) => html`<div><dt>${label}</dt><dd>${value}</dd></div>`)}</dl>`
  );
}

/** A row that leads out of the site. A title is only what somebody wrote, so `under` it stands where it leads. */
export const out = (url: string, called: string, under: readonly Piece[] = []): Html =>
  html`<a class="row" href="${url}" target="_blank" rel="noopener noreferrer"><span class="ic">${icon("out", 18)}</span><span class="t">${title(called)}${
    under.some(Boolean) ? html`<small>${under.map((one) => (one ? html`<span>${one}</span>` : null))}</small>` : null
  }</span></a>`;

/** A row for a page of this site. */
export const toPage = (id: string, called: string, under: readonly Piece[] = []): Html =>
  row({ href: `/a/${id}`, title: called, sign: html`<span class="ic">${icon("page", 18)}</span>`, under });

export interface Opens {
  /** Which line it is, so that it stays open on the next screen. */
  key: string;
  sign: Icon;
  says: string;
  /** How it stands now, at the end of the line. */
  now?: Piece;
  isOpen?: boolean;
}

/** A line that opens in its place, and shows what can be changed there. */
export const opens = ({ key, sign, says, now, isOpen }: Opens, inner: Piece): Html =>
  html`<details class="opens" data-key="${key}"${attributes({ open: isOpen })}><summary class="row"><span class="ic">${icon(sign, 18)}</span><span class="t">${says}</span>${now && html`<span class="m">${now}</span>`}${icon("down", 16)}</summary><div class="in">${inner}</div></details>`;

// --- Values that are changed where they stand ---

export interface Values {
  /** The field of the form, and what it is called. */
  name: string;
  label: string;
  /** What it is now, as one sees it and in words. */
  shows: Piece;
  says: string;
  /** Where the form goes that changes it, what leads back, and what else it sends. */
  action: string;
  back?: string;
  also?: Parameters<typeof form>[2];
  options: readonly { value: string | number; shows: Piece; isNow: boolean }[];
}

/** A value that looks like what it says, and opens all that it can be. */
export function valueMenu(screen: Screen, { name, label, shows, says, action, back, also, options }: Values): Html {
  const buttons = options.map(({ value, shows, isNow }) => {
    const about = attributes({
      name,
      value,
      type: isNow && "button", // which changes nothing
      "aria-current": isNow && "true",
    });
    return html`<button class="row"${about}>${shows}</button>`;
  });
  return standing(label, says, shows, form(screen, action, { ...also, back }, buttons));
}

const standing = (label: string, says: string, shows: Piece, inner: Html): Html =>
  html`<details class="menu stands" data-menu><summary aria-label="${label}: ${says}">${shows}${icon("down", 16)}</summary><div class="pop">${inner}</div></details>`;

export interface Labels {
  own: readonly string[];
  /** Those that others of the project have. */
  known: readonly string[];
  /** The address of the form, and what else it sends. It gets `had`, and `labels` as they are from then on. */
  action: string;
  values: Parameters<typeof form>[2];
  words: { labels: string; none: string; newLabel: string; save: string };
}

/** How many labels one chooses from. Whatever else there is can be written. */
const MANY = 12;

/** Labels are ticked, and a new one is written. */
export function labelMenu(screen: Screen, { own, known, action, values, words }: Labels): Html {
  const others = known.filter((label) => !own.includes(label)).slice(0, Math.max(MANY - own.length, 0));
  const box = (label: string, isOn: boolean) =>
    html`<label class="row"><input${attributes({ type: "checkbox", name: "labels", value: label, checked: isOn })}><span class="t">${label}</span></label>`;
  const another = { "aria-label": words.newLabel, placeholder: words.newLabel, maxlength: 40, autocomplete: "off" };
  const inner = [
    own.map((label) => html`<input type="hidden" name="had" value="${label}">`),
    own.map((label) => box(label, true)),
    others.map((label) => box(label, false)),
    field({ name: "labels", more: another }),
    html`<button class="btn go">${words.save}</button>`,
  ];
  const says = own.join(", ") || words.none;
  const shows = html`<span${attributes({ class: !own.length && "soft" })}>${says}</span>`;
  return standing(words.labels, says, shows, form(screen, action, values, inner));
}
