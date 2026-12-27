/**
 * What the comments on a page and on an issue have in common once they are on a screen (comment.ts): the keys are in
 * the field for an answer as soon as that opens, and at its word again when it closes.
 */
import { isConverting, on } from "./dom.browser.ts";

const FOLD = "details.reply";

/** Closes the field for an answer. Whoever was in it with the keys goes on from the word that opens it. */
function close(fold: HTMLDetailsElement): void {
  const had = fold.contains(document.activeElement);
  fold.open = false;
  if (had) fold.querySelector<HTMLElement>(":scope > summary")?.focus({ preventScroll: true });
}

// The word opens the field, and the next key is a letter of the answer: with a finger this brings the keyboard up. Under
// a long thread the field is far from its word, and comes into sight with its button.
on("click", `${FOLD} > summary`, (word, event) => {
  event.preventDefault();
  const fold = word.parentElement as HTMLDetailsElement;
  if (fold.open) return close(fold);
  fold.open = true;
  const field = fold.querySelector<HTMLElement>("textarea");
  field?.focus({ preventScroll: true });
  (field?.closest("form") ?? fold).scrollIntoView({ block: "nearest" });
});

// Escape closes what is nearest: a field for an answer in which nothing is written. What is begun there stays.
on("keydown", `${FOLD} textarea`, (field: HTMLTextAreaElement, event) => {
  if (event.key !== "Escape" || event.defaultPrevented || isConverting(event) || field.value.trim()) return;
  event.preventDefault();
  close(field.closest<HTMLDetailsElement>(FOLD)!);
});
