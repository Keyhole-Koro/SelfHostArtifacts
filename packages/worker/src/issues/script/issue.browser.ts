/**
 * What one writes in an issue, as /assets/issue.js: with pictures and a preview, and with boxes in a description that can
 * be ticked. The screens work without it, and it sends nothing by itself that is a form: the script of the frame does that
 * (ui/frame/turn.browser.ts).
 *
 * Here is what happens when; how it is done is in the files beside this one, each with the state that it needs.
 */
import { all, find, isConverting, on } from "../../ui/dom.browser.ts";
import { forgetDrafts, isBegun, keepDraft } from "../../ui/drafts.browser.ts";
import { forgetTicks, showBoxes, tick } from "./boxes.browser.ts";
import {
  dropPictures,
  holdPictures,
  isTaking,
  markField,
  pastePictures,
  pickPictures,
  picturesArrived,
} from "./pictures.browser.ts";
import { leavePreview, togglePreview } from "./preview.browser.ts";

// --- Pictures ---

on("paste", "textarea[data-upload]", pastePictures);
on("change", "[data-pick]", pickPictures);
document.addEventListener("dragover", holdPictures);
document.addEventListener("drop", dropPictures);
document.addEventListener("dragleave", ({ relatedTarget }) => {
  if (!relatedTarget) markField(); // out of the window
});

// A text goes when its pictures have arrived. If one does not, whoever wrote it decides what to do.
document.addEventListener(
  "submit",
  async (event) => {
    const form = event.target as HTMLFormElement;
    if (!isTaking(form)) return;
    event.preventDefault();
    if (form.ariaBusy === "true") return;
    const { submitter } = event;
    form.ariaBusy = "true";
    const haveArrived = await picturesArrived(form);
    form.ariaBusy = null;
    if (haveArrived) form.requestSubmit(submitter);
  },
  true, // before the script of the frame, which leaves alone what is stopped here
);

// --- The preview ---

on("click", "[data-toggle-preview]", togglePreview);
document.addEventListener(
  "invalid",
  ({ target }) => {
    // Something is missing in a text that is behind its preview.
    if (target instanceof HTMLTextAreaElement && target.hidden) leavePreview(target.form!);
  },
  true, // It does not bubble.
);

// --- Boxes ---

on("change", "input[data-box]", tick);
document.addEventListener("turned", showBoxes);
document.addEventListener("refused", showBoxes);
document.addEventListener("unsent", forgetTicks);

// --- Going on, and the end of writing ---

/** The way to a text that was begun and is not saved yet. */
function showBegun(): void {
  for (const link of all("a[data-goes-on]")) link.hidden = !link.dataset["goesOn"]!.split(" ").some(isBegun);
}
showBegun();
document.addEventListener("turned", showBegun);

on("click", "a[data-give-up]", (link) => forgetDrafts(link.closest("form")!));
// It has arrived, or they do not want to say it any more.
on("reset", "form", (form: HTMLFormElement) => {
  forgetDrafts(form);
  leavePreview(form);
  const fold = form.closest<HTMLDetailsElement>("details.edit");
  if (!fold) return;
  // Whoever was in it with the keys goes on from the word that opens it (ui/comment.browser.ts).
  const had = fold.contains(document.activeElement);
  fold.open = false;
  if (had) fold.querySelector<HTMLElement>(":scope > summary")?.focus({ preventScroll: true });
});

// --- A comment that one corrects ---

/** The field with what one has said (screens/talk.ts). */
const CORRECTED = '.comment textarea[data-draft^="edit:"]';
const corrected = (within: unknown): HTMLTextAreaElement | null =>
  within instanceof HTMLTextAreaElement && within.matches(CORRECTED) ? within : null;
/** The comment whose field one is in, until the keys are at its menu again. */
let correcting: string | undefined;

/** When a pointer was pressed in it last: that puts the caret where it was pressed. */
let pressedAt = Number.NEGATIVE_INFINITY;
document.addEventListener(
  "pointerdown",
  ({ target, timeStamp }) => {
    if (corrected(target)) pressedAt = timeStamp;
  },
  true,
);

/** One mostly adds to it, or mends its last words: the caret is at its end, and the end is in sight. */
function goOnAtEnd(field: HTMLTextAreaElement | null): void {
  if (!field) return;
  correcting = field.dataset["draft"]!.slice("edit:".length);
  const toEnd = () => {
    // They have been in it, and were elsewhere since: the caret is where they left it.
    if (document.activeElement !== field || field.selectionStart || field.selectionEnd) return;
    field.setSelectionRange(field.value.length, field.value.length);
    field.scrollTop = field.scrollHeight;
  };
  toEnd();
  // Safari puts the caret at the beginning once more, after it has told that a field of a page that loads has the keys.
  setTimeout(toEnd);
}
document.addEventListener("focusin", ({ target, timeStamp }) => {
  if (timeStamp - pressedAt > 500) goOnAtEnd(corrected(target));
});
goOnAtEnd(corrected(document.activeElement)); // A page that has loaded with the field has given it the keys already.

// Escape leaves it as it was, when nothing is changed in it. What is written is not thrown away by one key.
document.addEventListener(
  "keydown",
  (event) => {
    const field = corrected(event.target);
    if (!field || event.key !== "Escape" || isConverting(event) || field.value !== field.defaultValue) return;
    event.preventDefault();
    field.form?.querySelector<HTMLElement>("a[data-give-up]")?.click();
  },
  true, // before the frame, for which Escape closes what stands beside the centre
);

// The field is gone, saved or given up: the keys are where they came from, at the menu of the comment.
document.addEventListener("turned", () => {
  if (!correcting || document.querySelector(CORRECTED)) return;
  const now = document.activeElement;
  const menu = document.querySelector<HTMLElement>(`#c-${CSS.escape(correcting)} > header > .menu > summary`);
  correcting = undefined;
  // Nothing has them, or the centre as a whole, which the frame gives them to when what had them is gone.
  if (!now?.checkVisibility() || now.contains(menu)) menu?.focus({ preventScroll: true });
});

/**
 * Others have changed the description in the same place. The screen has it now as they left it: that is shown beside what
 * one has written, which is made from it from here on.
 */
document.addEventListener("refused", (event) => {
  if ((event as CustomEvent).detail !== "body_conflict") return;
  const form = event.target as HTMLFormElement;
  const base = find<HTMLTextAreaElement>("textarea[name=base]", form);
  if (base.value === base.defaultValue) return; // The site could not be asked for it.
  base.value = base.defaultValue;
  keepDraft(find<HTMLTextAreaElement>("textarea[name=body]", form));
  const clash = find<HTMLDetailsElement>("[data-clash]", form);
  clash.open = true;
  clash.scrollIntoView({ block: "nearest" });
});

// --- Single fields ---

/** Fills the list of a field for an issue's key, the first time that somebody goes there. */
on("focusin", "[data-options]", async (field: HTMLInputElement) => {
  const list = field.list!;
  if (list.options.length) return;
  const answer = await fetch(`/issues/options?project=${encodeURIComponent(field.dataset["options"]!)}`).catch(
    () => null,
  );
  if (!answer?.ok) return; // The next time, then.
  const { issues }: { issues: { key: string; title: string }[] } = await answer.json();
  const others = issues.filter(({ key }) => location.pathname !== `/issues/${key}`);
  list.replaceChildren(...others.map(({ key, title }) => new Option("", `${key} ${title}`)));
});

/** A title is one line, however many it takes on a phone. */
on("keydown", "textarea.title", (title: HTMLTextAreaElement, event) => {
  if (event.key !== "Enter" || isConverting(event) || event.metaKey || event.ctrlKey) return;
  event.preventDefault();
  find("textarea[name=body]", title.form!).focus();
});

/** The labels of a new issue: the button that opens them says which are picked. */
on("input", ".choose .labels", (labels: HTMLElement) => {
  const picked = all<HTMLInputElement>("input", labels).filter(({ type, checked, value }) =>
    type === "checkbox" ? checked : value.trim(),
  );
  const button = find("[data-labels]", labels);
  find("span", button).textContent = picked.map(({ value }) => value.trim()).join(", ") || button.dataset["labels"]!;
});
/** Enter in the field for another label is not meant for the whole issue. */
on("keydown", ".choose .labels input", (_, event) => {
  if (event.key === "Enter") event.preventDefault();
});
