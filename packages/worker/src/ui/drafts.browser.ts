/**
 * What is being written is kept on this device until it is sent (data-draft): the page may be closed, the network gone
 * or the session over. A draft's name says what it is for. What is picked in answer to a question has the question's
 * date in it too, so it never stands under another one.
 */
import { all, type Field } from "./dom.browser.ts";
import { keep, kept } from "./kept.browser.ts";

const PREFIX = "issues:draft:";
const nameOf = (field: Field) => PREFIX + field.dataset["draft"];

/** Whether something is kept under this name. */
export const isBegun = (name: string): boolean => !!kept(PREFIX + name);

/** The text that a description was made from. It is sent too, and tells the site what else has changed meanwhile. */
const baseOf = ({ name, form }: Field): HTMLTextAreaElement | null =>
  name === "body" && form ? form.querySelector("textarea[name=base]") : null;

/** `from`: the site has this text by now, and what stands in the field was made from it. */
export function keepDraft(field: Field, from?: string): void {
  const base = baseOf(field);
  if (base && from !== undefined) base.value = from;
  if (field.type !== "radio" && field.value === field.defaultValue) keep(nameOf(field));
  else keep(nameOf(field), base ? JSON.stringify({ text: field.value, base: base.value }) : field.value);
}

/**
 * What belongs to what is begun in a field, and is kept beside it: the passage that a comment is about. Nothing forgets
 * it. Whoever keeps it says when it is not so any more.
 */
export function keepWith(field: Field, what: string, value?: string): void {
  keep(`${nameOf(field)}:${what}`, value);
}
export const keptWith = (field: Field, what: string): string | null => kept(`${nameOf(field)}:${what}`);

/** What it returns makes drafts of them again, where nothing else was begun since. */
export function forgetDrafts(form: HTMLFormElement): () => void {
  const drafts = all<Field>("[data-draft]", form).map((field) => [nameOf(field), kept(nameOf(field))] as const);
  for (const [name] of drafts) keep(name);
  return () => {
    for (const [name, draft] of drafts) if (!kept(name)) keep(name, draft);
  };
}

/** These words are begun in the field of this name, unless something else is. */
export function begin(name: string, words: string): void {
  if (!isBegun(name)) keep(PREFIX + name, words);
}

/** Where nothing is asked any more, what was written in answer is a draft for the field that `data-else` names. */
export function passDraftsOn(form: HTMLFormElement): void {
  for (const field of all<Field>("[data-else]", form)) {
    const other = PREFIX + field.dataset["else"];
    if (kept(other)) continue; // Something else was begun there. Both stay as they are.
    keep(other, kept(nameOf(field)));
    keep(nameOf(field));
  }
}

export function restoreDrafts(root: ParentNode): void {
  for (const field of all<Field>("[data-draft]", root)) {
    const draft = kept(nameOf(field));
    if (field instanceof HTMLInputElement && field.type === "radio") field.checked = draft === field.value;
    else if (draft && field.value === field.defaultValue) restore(field, draft);
  }
}

/**
 * A draft is one thing on this device. What is written or sent in another tab is in the fields of this one too: a
 * field that still held what was sent elsewhere would send it a second time. Not in the field that somebody writes in
 * right now. `changed` is told each field that has other words by it.
 */
export function followDrafts(changed: (field: Field) => void): void {
  addEventListener("storage", ({ key, newValue }) => {
    if (!key?.startsWith(PREFIX)) return;
    for (const field of all<Field>(`[data-draft="${CSS.escape(key.slice(PREFIX.length))}"]`)) {
      if (field === document.activeElement && document.hasFocus()) continue;
      if (field instanceof HTMLInputElement && field.type === "radio") field.checked = newValue === field.value;
      else if (newValue) restore(field, newValue);
      else forget(field);
      changed(field);
    }
  });
}

/** Nothing is begun in it any more. */
function forget(field: Field): void {
  const base = baseOf(field);
  field.value = field.defaultValue;
  if (base) base.value = base.defaultValue;
}

function restore(field: Field, draft: string): void {
  const base = baseOf(field);
  if (base) {
    const written: { text: string; base: string } = JSON.parse(draft);
    field.value = written.text;
    base.value = written.base;
  } else field.value = draft;
  const fold = field.closest<HTMLDetailsElement>("details.edit, details.other");
  if (fold) fold.open = true;
}
