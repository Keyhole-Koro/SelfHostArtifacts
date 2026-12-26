/**
 * What one writes. It is kept on this device until it has arrived (drafts.browser.ts), for one may look at something else
 * meanwhile, the network may be gone or the session over.
 */
import { all, type Field, on } from "../dom.browser.ts";
import { forgetDrafts, keepDraft, restoreDrafts } from "../drafts.browser.ts";
import { fitAll, keepFit } from "../fit.browser.ts";

keepFit();
on("input", "[data-draft]", (field: Field) => {
  keepDraft(field);
  alike(field);
});

// Enter begins a new line. With ⌘ or Ctrl it sends what is written.
on("keydown", "textarea", ({ form }: HTMLTextAreaElement, event) => {
  if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.isComposing) return;
  event.preventDefault();
  form?.requestSubmit();
});

/** A question can stand twice on a screen, beside the centre and for a phone below it. So does the answer, then. */
function alike(field: Field): void {
  for (const twin of all<Field>(`[data-draft="${CSS.escape(field.dataset["draft"]!)}"]`))
    if (twin !== field) twin.value = field.value;
}

const nothing = () => {};
/** Makes a draft again of what has arrived last. */
let writeAgain = nothing;

/**
 * What was in a form has arrived, and is no draft any more, unless they have gone on writing meanwhile. If the form took back
 * what was sent before it, those words stand in their field again.
 */
export function arrived(form: HTMLFormElement, sent: URLSearchParams): void {
  if (form.matches(AGAIN)) again(form, sent);
  if (form.closest(".toast")) writeAgain();
  writeAgain = nothing;
  const fields = all<Field>("[data-draft]", form);
  if (fields.some(({ name, value }) => value !== sent.get(name))) return;
  writeAgain = forgetDrafts(form);
  form.reset();
  fields.forEach(alike);
}

/** A form that adds one thing after the other to a list (`form()` in ui/parts.ts). */
const AGAIN = "form[data-again]";
/** What one writes or picks in a form. */
const FIELDS = "input:not([type=hidden]), select, textarea";

/**
 * One thing has arrived from such a form. On the screen with that thing in its list the form is as it was before one wrote
 * in it, and its first field has the keys, so that the next thing is written at once: whether the form is still the same
 * one or was drawn anew, and whether a key sent it or a press on its button. Whoever has gone on writing meanwhile, there or
 * in another field, is left alone.
 */
function again(form: HTMLFormElement, sent: URLSearchParams): void {
  const action = form.getAttribute("action");
  const fieldsOf = (one: HTMLFormElement) => all<Field | HTMLSelectElement>(FIELDS, one);
  const wroteOn = fieldsOf(form).some(({ name, value }) => value !== (sent.get(name) ?? ""));
  const next = () => {
    const one = all<HTMLFormElement>(AGAIN).find((other) => other.getAttribute("action") === action);
    const elsewhere = document.activeElement?.closest(FIELDS);
    if (!one || (one === form && wroteOn) || (elsewhere && !one.contains(elsewhere))) return;
    one.reset();
    fieldsOf(one)[0]?.focus();
  };
  document.addEventListener("turned", next, { once: true });
}

/** The fields that have come with a screen hold what was written in them the last time. */
export function writeOn(): void {
  restoreDrafts(document);
  fitAll(document);
}
