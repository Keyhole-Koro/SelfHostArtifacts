/**
 * What one writes. It is kept on this device until it has arrived (drafts.browser.ts), for one may look at something else
 * meanwhile, the network may be gone or the session over.
 */
import { all, type Field, find, isConverting, on } from "../dom.browser.ts";
import { begin, followDrafts, forgetDrafts, keepDraft, restoreDrafts } from "../drafts.browser.ts";
import { fitAll, keepFit } from "../fit.browser.ts";
import { keepTicks } from "./menus.browser.ts";

keepFit();
followDrafts((field) => fitAll(field.parentElement ?? document));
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
 * next: it stays in the field, without the words that were sent. In a field that came with a text they have gone on
 * changing that text, and all of it stays. Where they have changed something else, all of it stays, too.
 * If the form took back what was sent before it, those words stand in their field again.
 */
export function arrived(form: HTMLFormElement, sent: URLSearchParams): void {
  // What they have ticked in its menu since is put back when the screen shows what has arrived (menus.browser.ts).
  if (keepTicks(form, sent)) return;
  if (form.matches(AGAIN)) again(form, sent);
  if (form.closest(".toast")) writeAgain();
  const { writes, words } = form.dataset;
  if (writes && words) begin(writes, words);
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
 *
 * A field that came with a text (a description, a title, one's own comment) is for changing that text, and what stands
 * behind the words that were sent is no new one: what it returns puts all of it back, as a change of what has arrived.
 */
function wroteOn(field: Field, sent: URLSearchParams): (() => void) | undefined {
  const arrived = sent.get(field.name);
  if (!(field instanceof HTMLTextAreaElement) || arrived === null) return undefined;
  if (field.defaultValue) {
    const { value, selectionStart, selectionEnd } = field;
    return () => {
      field.value = value;
      field.setSelectionRange(selectionStart, selectionEnd);
      keepDraft(field, arrived);
    };
  }
  if (!arrived || !field.value.startsWith(arrived)) return undefined;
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
  const hasGoneOn = fieldsOf(form).some(({ name, value }) => value !== (sent.get(name) ?? ""));
  const next = () => {
    const one = all<HTMLFormElement>(AGAIN).find((other) => other.getAttribute("action") === action);
    const elsewhere = document.activeElement?.closest(FIELDS);
    if (!one || (one === form && hasGoneOn) || (elsewhere && !one.contains(elsewhere))) return;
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

/**
 * The title of an issue is one line, however many it takes on a phone: Enter goes on to the text. This is here and not
 * with the issues, whose script may still be on its way when somebody writes in the first screen that needs it.
 */
on("keydown", "textarea.title", (title: HTMLTextAreaElement, event) => {
  if (event.key !== "Enter" || isConverting(event) || event.metaKey || event.ctrlKey) return;
  event.preventDefault();
  find("textarea[name=body]", title.form!).focus();
});
