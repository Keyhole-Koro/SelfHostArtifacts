/**
 * What is being written is kept on this device until it is sent (data-draft): the page may be closed, the network gone
 * or the session over. A draft's name says what it is for. What is picked in answer to a question has the question's
 * date in it too, so it never stands under another one.
 */
import { all } from "../../ui/dom.browser.ts";
import type { Field } from "./fields.browser.ts";
import { keep, kept } from "./kept.browser.ts";

const nameOf = (field: Field) => `draft:${field.dataset["draft"]}`;

/** The text that a description was made from. It is sent too, and tells the site what else has changed meanwhile. */
export const baseOf = (form: HTMLFormElement): HTMLTextAreaElement | null => form.querySelector("textarea[name=base]");

export function keepDraft(field: Field): void {
  const base = field.form && baseOf(field.form);
  if (field.type !== "radio" && field.value === field.defaultValue) keep(nameOf(field));
  else keep(nameOf(field), base ? JSON.stringify({ text: field.value, base: base.value }) : field.value);
}

export function forgetDrafts(form: HTMLFormElement): void {
  for (const field of all<Field>("[data-draft]", form)) keep(nameOf(field));
}

export function restoreDrafts(root: ParentNode): void {
  for (const field of all<Field>("[data-draft]", root)) {
    const draft = kept(nameOf(field));
    if (field instanceof HTMLInputElement && field.type === "radio") field.checked = draft === field.value;
    else if (draft && field.value === field.defaultValue) restore(field, draft);
  }
}

function restore(field: Field, draft: string): void {
  const base = field.form && baseOf(field.form);
  if (base) {
    const written: { text: string; base: string } = JSON.parse(draft);
    field.value = written.text;
    base.value = written.base;
  } else field.value = draft;
  const fold = field.closest<HTMLDetailsElement>("details.edit");
  if (fold) fold.open = true;
}
