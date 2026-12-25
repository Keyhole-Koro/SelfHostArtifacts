/**
 * Questions that wait, one under the other (issues/asked.ts): one of them is open, and the others are a line each. What
 * opens is in sight from its title on.
 */
import { all, elementOf, on } from "../dom.browser.ts";
import { calm } from "./sheets.browser.ts";

type Question = HTMLDetailsElement;
const questionsIn = (list: Element) => all<Question>(":scope > .q", list);
const titleOf = (question: Question) => question.querySelector("summary")!;
/** What it scrolls in. */
const paneOf = (question: Question) => question.closest<HTMLElement>(".pane, main")!;

/** Folds the others of the list, or all of them. */
function openOnly(question: Question | undefined, list: Element): void {
  for (const one of questionsIn(list)) one.open = one === question;
}

on("click", ".q > summary", (title, event) => {
  if (elementOf(event.target)?.closest("a")) return;
  event.preventDefault();
  const question = title.parentElement as Question;
  const { top } = title.getBoundingClientRect();
  openOnly(question.open ? undefined : question, question.parentElement!);
  // It stays under the finger, whatever has folded above it.
  paneOf(question).scrollTop += title.getBoundingClientRect().top - top;
  if (!question.open) return;
  bringUp(question, calm.matches ? "instant" : "smooth");
  letRead(question);
});

/** Scrolls until all of a question is in sight, or as much from its title on as there is room for. */
function bringUp(question: Question, behavior: ScrollBehavior): void {
  const pane = paneOf(question);
  const [sight, { top, bottom }] = [pane.getBoundingClientRect(), question.getBoundingClientRect()];
  const by = Math.min(top - sight.top, Math.max(0, bottom - sight.bottom));
  pane.scrollBy({ top: by, behavior });
}

/**
 * What else takes an answer at one tap: what one issue asks or what was made for it, what agents would like to change, and
 * what they are told.
 */
const AT_ONE_TAP = ".now, .review, .offer, .wishes";

/**
 * What has come into sight takes no answer for a moment. It may have come under the finger just now, and the second tap
 * of a double tap was not meant for it.
 */
function letRead(part: Element): void {
  part.classList.add("just-come");
  setTimeout(() => part.classList.remove("just-come"), 1000);
}

/**
 * Notes before the screen changes which question of each list is open. What it returns keeps that afterwards, also when
 * the reader has folded all of them. If it is gone, the one after it opens, and comes into sight if `held`, where the
 * reader is, was in the one that has gone. One that has come back opens as well: they have just taken their answer back
 * in the line at the lower edge.
 */
export function keepAsked(held: Element | null = null): () => void {
  const lists = all(".asks").map((list) => {
    const questions = questionsIn(list);
    const at = questions.findIndex((one) => one.open);
    const open = questions[at];
    const after = [...questions.slice(at), ...questions.slice(0, at).reverse()];
    const hasFocus = !!open?.contains(document.activeElement);
    return { list, questions, open, after, said: open?.textContent, hasFocus };
  });
  const pressed = held?.closest(".q");
  const isUndone = !!held?.closest(".toast");
  const others = new Map(all(AT_ONE_TAP).map((one) => [one, one.textContent]));
  return () => {
    for (const one of all(AT_ONE_TAP)) if (others.get(one) !== one.textContent) letRead(one);
    for (const { list, questions, open, after, said, hasFocus } of lists) {
      const back = isUndone ? questionsIn(list).find((one) => !questions.includes(one)) : undefined;
      const next = back ?? (open && after.find((one) => one.isConnected));
      if (open && !next) continue; // The whole list is another one.
      openOnly(next, list);
      if (!next || next.textContent === said) continue;
      letRead(next);
      if (open !== pressed && !back) continue;
      bringUp(next, "instant");
      if (hasFocus) titleOf(next).focus({ preventScroll: true });
    }
  };
}
