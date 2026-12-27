/**
 * A form with words in it that was not sent says so where the words were written: a line at its end, with what can be
 * done about it. The line stays until the form is sent again: the frame leaves it there when the screen changes
 * (`data-ours` in morph.browser.ts). Where the form is not on the screen any more, the line at the lower edge leads
 * back to it.
 */
import { all, type Field, make } from "../dom.browser.ts";
import type { Lang } from "../lang.ts";
import { hostOf, isSomethingUnsaved, movedTo, wayThere } from "../moved.browser.ts";
import { MOVED_WORDS } from "../moved-words.ts";
import { type Answer, sayWhy, signInAt } from "../reach.browser.ts";
import { say } from "./toast.browser.ts";
import { SCRIPT_WORDS } from "./words.ts";

const lang = document.documentElement.lang as Lang;
const t = SCRIPT_WORDS[lang];

/** What a reader writes words in. */
const WORDS = "textarea, input:not([type=hidden], [type=checkbox], [type=radio], [type=submit], [type=button])";
const wordsIn = (form: HTMLFormElement): Field[] =>
  all<Field>(WORDS, form).filter(({ value, defaultValue }) => value && value !== defaultValue);
/** Those that are kept on this device until they are sent (drafts.browser.ts). */
const isKept = (form: HTMLFormElement): boolean => all<Field>("[data-draft]", form).some(({ value }) => value);

/** It is on the screen, and can be seen. */
const stands = (form: HTMLFormElement): boolean => form.isConnected && form.getClientRects().length > 0;

const lineOf = (form: HTMLFormElement) => form.querySelector<HTMLElement>(":scope > .trouble[data-ours]");

/** The form is sent again: what it said of the last time is over. */
export function takeLine(form: HTMLFormElement): void {
  lineOf(form)?.remove();
}

function leaveLine(form: HTMLFormElement, says: string, ...acts: HTMLElement[]): void {
  takeLine(form);
  const words = make("span", { className: "w" }, says);
  const line = make("p", { className: "trouble", role: "status" }, words, make("span", {}, ...acts));
  line.dataset["ours"] = "";
  form.append(line);
  line.scrollIntoView({ block: "nearest" });
}

/**
 * Nothing has come of a form: no answer, or the reader is signed out. `button` is what sent it, `from` the address of
 * the screen that it was sent from.
 */
export function sayUnsent(
  answer: Answer | undefined,
  form: HTMLFormElement,
  button: HTMLElement | null,
  from: string,
): void {
  const [written] = wordsIn(form);
  // What is kept leads through the signing in and back: the words are in their field again there.
  if (!written || (answer && (isKept(form) || !stands(form)))) sayWhy(answer, isKept(form));
  else if (!stands(form)) say(t.unsentThere, make("a", { href: from }, t.show));
  else {
    const again = () => {
      // The button goes with its line: the keys are in the words again.
      written.focus({ preventScroll: true });
      form.requestSubmit(button?.isConnected && (button as HTMLButtonElement).form === form ? button : null);
    };
    const tryAgain = make("button", { type: "button", className: "btn", onclick: again }, t.again);
    // Nothing but the screen keeps the words of somebody who is signed out: they sign in beside it.
    const signIn = make("a", { className: "btn", href: signInAt(), target: "_blank" }, t.signIn);
    if (answer) leaveLine(form, t.signedOutHere, signIn, tryAgain);
    else leaveLine(form, t.unsent, tryAgain);
  }
}

/** The site has moved, and a form that went to its old address was not taken. Its words are still in it. */
export function sayMoved(answer: Answer, form: HTMLFormElement): void {
  const { moved } = answer;
  const isWritten = wordsIn(form).length > 0;
  if (!moved || !isWritten || !stands(form)) sayWhy(answer, isWritten);
  else leaveLine(form, MOVED_WORDS[lang].unsaved(hostOf(moved)), wayThere(movedTo(moved), true, "btn"));
}

/** Whether nobody has written anything here that would be left behind. Else they are told, and stay with it. */
export function mayLeaveFor(moved: string, there: string): boolean {
  // What was typed to find something is no words to keep.
  const isFinder = (field: Field) => field.matches("[data-live]") || !!field.closest("[role=search]");
  const isWritten = all<HTMLFormElement>(".app form").some((form) => wordsIn(form).some((field) => !isFinder(field)));
  if (!isWritten && !isSomethingUnsaved()) return true;
  say(MOVED_WORDS[lang].unsent(hostOf(moved)), wayThere(there, true));
  return false;
}
