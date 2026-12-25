import { attributes, type Html, html, type Piece } from "./html.ts";

/** What forms are made of. How they look is in style/forms.css. */

export interface Field {
  name: string;
  /** What it is called, above it. */
  label: string;
  value?: string | undefined;
  /** Under it, small: what somebody has to know before they write. */
  hint?: Piece;
  /** Where two forms of a screen have a field of this name. */
  id?: string;
  /** More for the <input>: type, required, maxlength, autocomplete … */
  more?: Readonly<Record<string, string | number | boolean | undefined>>;
}

/** A line to write in, with its name. */
export const field = ({ name, label, value, hint, id = `field-${name}`, more }: Field): Html =>
  html`<div class="field"><label for="${id}">${label}</label><input${attributes({
    id,
    name,
    value,
    "aria-describedby": hint ? `${id}-hint` : undefined,
    ...more,
  })}>${hint && html`<small id="${id}-hint">${hint}</small>`}</div>`;
