/**
 * The script of the issues' pages, as /assets/issues.js. The pages work without it, for every change is a plain form.
 * With it
 * - a form (data-send) is sent in place, and the parts of the page (data-part) that changed are replaced;
 * - what others change arrives by itself;
 * - what is being written is kept until it is sent, and can have pictures and a preview;
 * - a state is changed from an issue's icon in a list, or by dragging its card on the board.
 *
 * Here is what happens when; how it is done is in the files beside this one, each with the state that it needs.
 */
import { all, elementOf, on } from "../../ui/dom.browser.ts";
import { dropCard, holdCard, letCardGo, liftCard, markColumn } from "./board.browser.ts";
import { keepDraft, restoreDrafts } from "./drafts.browser.ts";
import { fit, offerIssues, suggestKey } from "./fields.browser.ts";
import { filter, filterSoon } from "./filters.browser.ts";
import { keepFold, restoreFolds } from "./folds.browser.ts";
import { dropPictures, holdPictures, markField, pastePictures, takePictures } from "./pictures.browser.ts";
import { leavePreview, togglePreview } from "./preview.browser.ts";
import { giveUp, sendForm, tick } from "./send.browser.ts";
import { closeStateMenu, stateMenuKey, toggleStateMenu } from "./states.browser.ts";
import { look } from "./watch.browser.ts";

// --- The page, and each part that takes the place of an old one ---

function ready(root: ParentNode): void {
  restoreFolds(root);
  // They would do nothing without this script, so the site hides them.
  for (const control of all("label.pictures, [data-toggle-preview]", root)) control.hidden = false;
  restoreDrafts(root);
  all<HTMLTextAreaElement>("textarea", root).forEach(fit);
}
ready(document);
document.addEventListener("parts", ({ target }) => ready(target as HTMLElement));

// --- What others change ---

setInterval(look, 30_000);
document.addEventListener("visibilitychange", look);
window.addEventListener("pageshow", ({ persisted }) => {
  if (persisted) void look();
});

// --- Sending ---

on("submit", "[data-send]", (form: HTMLFormElement, e) => {
  if (e.defaultPrevented) return; // they were asked whether they are sure, and are not
  e.preventDefault();
  return sendForm(form, e.submitter);
});
on("change", "[data-auto]", (field: HTMLSelectElement) => {
  field.blur(); // done with it, so that its part can be replaced
  field.form!.requestSubmit();
});
on("change", "input[data-box]", tick);
on("click", "[data-close]", giveUp);

// --- Writing ---

on("input", "[data-draft]", keepDraft);
on("input", "textarea", fit);
on("input", "[data-suggest-key]", suggestKey);
on("focusin", "[data-options]", offerIssues);
on("click", "[data-toggle-preview]", togglePreview);
on("paste", "textarea[data-upload]", pastePictures);
on("change", "[data-pick]", (picked: HTMLInputElement) => {
  takePictures(picked.form!.querySelector("textarea[data-upload]")!, picked.files!);
  picked.value = "";
});
// These two do not bubble.
document.addEventListener(
  "toggle",
  ({ target }) => {
    if (target instanceof HTMLDetailsElement && target.open) all<HTMLTextAreaElement>("textarea", target).forEach(fit);
  },
  true,
);
document.addEventListener(
  "invalid",
  ({ target }) => {
    // Something is missing in a text that is behind its preview.
    if (target instanceof HTMLTextAreaElement && target.hidden) leavePreview(target.form!);
  },
  true,
);

// --- Lists ---

const SEARCH = "[data-filters] input[type=search]";

on("submit", "[data-filters]", (form: HTMLFormElement, e) => {
  e.preventDefault();
  return filter(form);
});
on("change", "[data-filters] select", (field: HTMLSelectElement) => filter(field.form!));
on("input", SEARCH, (field: HTMLInputElement, e) => {
  if (!e.isComposing) filterSoon(field.form!);
});
on("compositionend", SEARCH, (field: HTMLInputElement) => filter(field.form!));
on("click", "[data-fold] > summary", (summary, e) => {
  if (!elementOf(e.target)?.closest("a, button")) keepFold(summary.parentElement as HTMLDetailsElement);
});
on("click", "[data-state-of]", toggleStateMenu);
document.addEventListener("click", ({ target }) => {
  if (!elementOf(target)?.closest("[data-state-of], .menu-state")) closeStateMenu();
});

// --- Dragging: cards on the board, and pictures into a text ---

on("dragstart", ".card-issue[draggable=true]", liftCard);
document.addEventListener("dragend", letCardGo);
document.addEventListener("dragover", (e) => {
  holdCard(e);
  holdPictures(e);
});
document.addEventListener("dragleave", ({ relatedTarget }) => {
  if (relatedTarget) return;
  markColumn(); // out of the window
  markField();
});
document.addEventListener("drop", (e) => {
  dropCard(e);
  dropPictures(e);
});

// --- Keys ---

document.addEventListener("keydown", (e) => {
  if (stateMenuKey(e)) return;
  const { target, key } = e;
  const command = e.metaKey || e.ctrlKey;
  if (key === "Enter" && command && target instanceof HTMLTextAreaElement && target.form) {
    e.preventDefault();
    target.form.requestSubmit(target.form.querySelector<HTMLElement>("button[type=submit]"));
  }
  if (command || e.altKey || elementOf(target)?.matches("input, textarea, select")) return;
  if (key === "c") document.querySelector<HTMLElement>("a[data-new]")?.click();
  if (key === "/") {
    const search = document.querySelector<HTMLElement>(SEARCH);
    if (!search) return;
    e.preventDefault();
    search.focus();
  }
});
