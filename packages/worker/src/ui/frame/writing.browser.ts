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
 * What was in a form has arrived, and is no draft any more, unless they have gone on writing meanwhile. If the form took back
 * what was sent before it, those words stand in their field again.
 */
export function arrived(form: HTMLFormElement, sent: URLSearchParams): void {
  if (form.closest(".toast")) writeAgain();
  writeAgain = nothing;
  const fields = all<Field>("[data-draft]", form);
  if (fields.some(({ name, value }) => value !== sent.get(name))) return;
  writeAgain = forgetDrafts(form);
  form.reset();
  fields.forEach(alike);
}

/** The fields that have come with a screen hold what was written in them the last time. */
export function writeOn(): void {
  restoreDrafts(document);
  fitAll(document);
}
