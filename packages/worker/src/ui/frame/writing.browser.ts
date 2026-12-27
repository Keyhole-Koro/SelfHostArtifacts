/**
 * What one writes. It is kept on this device until it has arrived (drafts.browser.ts), for one may look at something else
 * meanwhile, the network may be gone or the session over.
 */
import { all, type Field, isConverting, on } from "../dom.browser.ts";
import { forgetDrafts, keepDraft, restoreDrafts } from "../drafts.browser.ts";
import { fitAll, keepFit } from "../fit.browser.ts";

keepFit();
on("input", "[data-draft]", (field: Field) => {
  keepDraft(field);
  alike(field);
});

// Enter begins a new line. With ⌘ or Ctrl it sends what is written.
on("keydown", "textarea", ({ form }: HTMLTextAreaElement, event) => {
  if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || isConverting(event)) return;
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
 * What was in a form has arrived, and is no draft any more. What they have written behind it meanwhile is what they begin
 * next: it stays in the field, without the words that were sent. Where they have changed something else, all of it stays.
 * If the form took back what was sent before it, those words stand in their field again.
 */
export function arrived(form: HTMLFormElement, sent: URLSearchParams): void {
  if (form.closest(".toast")) writeAgain();
  writeAgain = nothing;
  const fields = all<Field>("[data-draft]", form);
  const more = fields.filter(({ name, value }) => value !== sent.get(name)).map((field) => wroteOn(field, sent));
  if (!more.every((goOn) => goOn !== undefined)) return;
  const had = document.activeElement;
  writeAgain = forgetDrafts(form);
  form.reset();
  for (const goOn of more) goOn();
  // A form that closes with what has arrived has given the keys away (issues/script/issue.browser.ts).
  if (more.length && had instanceof HTMLElement && form.contains(had) && had.checkVisibility())
    had.focus({ preventScroll: true });
  fitAll(form);
  fields.forEach(alike);
}

/**
 * The words that stand in a text behind those that were sent. What it returns puts them into the field alone, with the
 * caret where it was among them. Undefined where the text does not begin with what was sent.
 */
function wroteOn(field: Field, sent: URLSearchParams): (() => void) | undefined {
  const arrived = sent.get(field.name);
  if (!(field instanceof HTMLTextAreaElement) || !arrived || !field.value.startsWith(arrived)) return undefined;
  const words = field.value.slice(arrived.length).trimStart();
  const gone = field.value.length - words.length;
  const [from, to] = [field.selectionStart, field.selectionEnd].map((at) => Math.max(0, at - gone));
  return () => {
    field.value = words;
    field.setSelectionRange(from!, to!);
    keepDraft(field);
    const fold = field.closest<HTMLDetailsElement>("details.edit, details.other");
    if (fold && words) fold.open = true;
  };
}

/** The fields that have come with a screen hold what was written in them the last time. */
export function writeOn(): void {
  restoreDrafts(document);
  fitAll(document);
}
