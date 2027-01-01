/**
 * What the comments on a page and on an issue have in common once they are on a screen (comment.ts): the keys are in
 * the field for an answer as soon as that opens, and at its word again when it closes. And they stay among the comments
 * when one of them goes with what was done to it.
 */
import { all, isConverting, on } from "./dom.browser.ts";

/** What is written under the word that asks for it: an answer, or why one gives back what was made (issues/screens/receive.ts). */
const FOLD = "details:is(.reply, .back)";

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

// --- The keys stay where the work is ---

/** The name of a comment on the screen, and whether it stands in a card at a passage or among all of them. */
const nameOf = (one: Element): string => one.id || (one as HTMLElement).dataset["key"] || "";
const isInCard = (one: Element): boolean => !!one.closest(".remark");
const called = (name: string, inCard: boolean): Element | undefined =>
  all(".comment").find((one) => nameOf(one) === name && isInCard(one) === inCard);

/** What Tab leads to in a comment. */
const REACHED = "a[href], button, summary, textarea, input:not([type=hidden])";

/**
 * A form in a comment is on its way, sent by whoever had the keys in it: the comment may go with it, settled or deleted.
 * `near` are the comments at which one goes on then, the nearest first: the one that takes its place, the one before
 * it, what it answers, and itself, where it has only gone elsewhere on the screen.
 */
let sent: { inCard: boolean; near: string[]; from: "menu" | "end" | "" } | undefined;
document.addEventListener(
  "submit",
  ({ target }) => {
    const form = target as HTMLFormElement;
    const one = form.closest(".comment");
    sent = undefined;
    // A text that is written in a comment has its own way: an answer stays, and what is corrected comes back. The keys
    // are in the comment: a menu has taken them back from its button by now (ui/frame.browser.ts).
    if (!one?.contains(document.activeElement) || form.querySelector("textarea")) return;
    const beside = [one.nextElementSibling, one.previousElementSibling, one.parentElement?.closest(".comment"), one];
    sent = {
      inCard: isInCard(one),
      near: beside.filter((other) => other?.matches(".comment")).map((other) => nameOf(other!)),
      from: form.closest(".menu") ? "menu" : form.closest(".thread-end") ? "end" : "",
    };
  },
  true,
);

/**
 * What does the same in another comment as what was pressed: its menu, or the button at its end, which a thread that is
 * alone in a card has at the top of the card. Else its first link.
 */
function alike(one: Element, from: "menu" | "end" | ""): HTMLElement | undefined {
  const ends = [":scope > .thread-end button", ":scope > header form button"] as const;
  const same =
    from === "menu"
      ? one.querySelector<HTMLElement>(":scope > header > .menu > summary")
      : from === "end"
        ? (one.querySelector<HTMLElement>(ends[0]) ?? one.closest(".remark")?.querySelector<HTMLElement>(ends[1]))
        : null;
  return same ?? all(REACHED, one).find((control) => control.checkVisibility());
}

document.addEventListener("turned", () => {
  const was = sent;
  sent = undefined;
  if (!was) return;
  // After everybody has heard of the turn: a card at a passage is drawn then (pages/script/card.browser.ts).
  queueMicrotask(() => {
    const now = document.activeElement;
    const next = was.near.map((name) => called(name, was.inCard)).find((one) => one?.checkVisibility());
    const to = (next && alike(next, was.from)) ?? document.querySelector<HTMLElement>("main");
    // Something has the keys that one can use: what was pressed is still there, or they went back to the page.
    if (!to || (now?.checkVisibility() && !now.contains(to))) return;
    if (to.matches("main")) to.tabIndex = -1;
    to.focus({ preventScroll: true });
    to.scrollIntoView({ block: "nearest" });
  });
});
