import { attributes, type Html, html, type Piece } from "./html.ts";
import { icon } from "./icons.ts";
import { form, title } from "./parts.ts";
import type { Screen } from "./screen.ts";

/** What forms are made of, and lists of things that can be changed. How they look is in style/forms.css. */

type More = Readonly<Record<string, string | number | boolean | undefined>>;

export interface Field {
  name: string;
  /** What it is called, above it. Without one it needs an `aria-label` in `more`. */
  label?: string;
  value?: string | undefined;
  /** Under it, small: what somebody has to know before they write. */
  hint?: Piece;
  /** Where two forms of a screen have a field of this name. With neither a label nor a hint it has none. */
  id?: string;
  /** More for the <input>: type, required, maxlength, autocomplete … */
  more?: More;
}

/** A line to write in, with its name. */
export const field = ({ name, label, value, hint, id = `field-${name}`, more }: Field): Html =>
  html`<div class="field">${label && html`<label for="${id}">${label}</label>`}<input${attributes({
    id: (label || hint) && id,
    name,
    value,
    "aria-describedby": hint ? `${id}-hint` : undefined,
    ...more,
  })}>${hint && html`<small id="${id}-hint">${hint}</small>`}</div>`;

export interface Select extends Pick<Field, "name" | "label" | "hint" | "id" | "more"> {
  options: readonly { value: string; says: string }[];
  /** The one that is chosen, if not the first. */
  value?: string | undefined;
}

/** One of many, which the browser shows in its own way. */
export const select = ({ name, label, value, options, hint, id = `field-${name}`, more }: Select): Html =>
  html`<div class="field">${label && html`<label for="${id}">${label}</label>`}<span class="select"><select${attributes({ id: label && id, name, "aria-describedby": hint ? `${id}-hint` : undefined, ...more })}>${options.map(
    (one) => html`<option${attributes({ value: one.value, selected: one.value === value })}>${one.says}</option>`,
  )}</select>${icon("down", 16)}</span>${hint && html`<small id="${id}-hint">${hint}</small>`}</div>`;

/** A longer text, as high as what is in it. */
export const longText = ({ name, label, value, hint, id = `field-${name}`, more }: Field): Html =>
  html`<div class="field">${label && html`<label for="${id}">${label}</label>`}<textarea${attributes({
    id,
    name,
    rows: 3,
    "aria-describedby": hint ? `${id}-hint` : undefined,
    ...more,
  })}>${value}</textarea>${hint && html`<small id="${id}-hint">${hint}</small>`}</div>`;

export interface Message extends Pick<Field, "name" | "value" | "id"> {
  /** What to write, in the empty field. */
  says: string;
  /** What the button does, for whoever only hears it. */
  send: string;
  max: number;
  /** Under this name the browser keeps what is not sent yet, */
  draft: string;
  /** and under this one as soon as what it answers is gone (ui/drafts.browser.ts). */
  orElse?: string;
}

/** Words for somebody: a field that grows, with a round button in its corner that sends them. */
export const message = ({ name, says, send, max, draft, orElse, value, id }: Message): Html =>
  html`<div class="write tall"><textarea${attributes({
    id,
    name,
    required: true,
    maxlength: max,
    "data-draft": draft,
    "data-else": orElse,
    "aria-label": says,
    placeholder: says,
  })}>${value}</textarea><button class="btn go" aria-label="${send}">${icon("send", 20)}</button></div>`;

/** One of a few, all in sight, each with what it means. */
export const radios = (
  name: string,
  value: string,
  all: readonly { value: string; says: string; means: string }[],
  label: string,
): Html =>
  html`<div class="radios" role="radiogroup" aria-label="${label}">${all.map(
    (one) =>
      html`<label><input${attributes({ type: "radio", name, value: one.value, checked: one.value === value })}><span>${one.says}<small>${title(one.means)}</small></span></label>`,
  )}</div>`;

/**
 * Something that somebody takes along: a link, or a part of one. `hidden`: what stands there in place of a secret.
 * `isNew`: it was just made, and taking it along is what comes next, so its button has the keys and Enter copies. The
 * next one that is made is another line, with a button that nobody has pressed.
 */
export const copyLine = (text: string, words: { copy: string; copied: string }, hidden?: string, isNew = false): Html =>
  html`<div${attributes({ class: "copy", "data-key": isNew && text })}>${hidden ? html`<span>${title(hidden)}</span>` : html`<code>${text}</code>`}<button${attributes({ type: "button", class: "btn", "data-copy": text, "data-copied": words.copied, autofocus: isNew })}>${words.copy}</button></div>`;

export interface Item {
  /** What kind of thing it is, as an icon of 18 px. */
  sign?: Piece;
  title: Piece;
  /** What stands under the title, small, each apart from the next. */
  under?: readonly Piece[];
  /** What can be done with it. */
  acts?: Piece;
  /** What stands below, as wide as the title. */
  more?: Piece;
}

/** A line about a thing that can be changed. Unlike a row it is no link as a whole. */
export function item({ sign, title: called, under = [], acts, more }: Item): Html {
  const small = under.filter((one) => one || one === 0);
  return html`<li>${sign}<div class="t">${typeof called === "string" ? title(called) : called}${
    small.length > 0 && html`<small>${small.map((one) => html`<span>${one}</span>`)}</small>`
  }${more}</div>${acts && html`<div class="acts">${acts}</div>`}</li>`;
}

/** Such lines under each other, or what is said while there is none. */
export const items = (all: readonly Html[], none?: string): Piece =>
  all.length ? html`<ul class="items">${all}</ul>` : none && html`<p class="empty">${title(none)}</p>`;

export interface Sure {
  /** What the button says. */
  does: string;
  /** To what, for whoever only hears the button. */
  to?: string | undefined;
  /** What will be gone. */
  says: Piece;
  action: string;
  values?: Parameters<typeof form>[2];
}

/** A button for what no other button brings back: it says what will be gone, and has the button that does it. */
export const sure = (screen: Screen, { does, to, says, action, values = {} }: Sure): Html =>
  card(
    { does, to },
    html`<p>${typeof says === "string" ? title(says) : says}</p>${form(screen, action, values, html`<button class="btn go">${does}</button>`)}`,
  );

/** A button that opens a small card above the screen. */
export const card = ({ does, to }: Pick<Sure, "does" | "to">, inner: Piece): Html =>
  html`<details class="menu" data-menu><summary class="btn flat">${does}${to && html`<span class="unseen"> ${to}</span>`}</summary><div class="pop">${inner}</div></details>`;
