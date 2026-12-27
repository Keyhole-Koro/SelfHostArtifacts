/**
 * A form with words in it that was not sent says so where the words were written: a line at its end, with what can be
 * done about it. The line stays until the form is sent again: the frame leaves it there when the screen changes
 * (`data-ours` in morph.browser.ts). Where the form is not on the screen any more, the line at the lower edge leads
 * back to it.
 */
import { all, type Field, make } from "../dom.browser.ts";
import type { Lang } from "../lang.ts";
import { type Answer, sayWhy, signInAt } from "../reach.browser.ts";
import { say } from "./toast.browser.ts";
import { SCRIPT_WORDS } from "./words.ts";

const t = SCRIPT_WORDS[document.documentElement.lang as Lang];

/** What a reader writes words in. */
const WORDS = "textarea, input:not([type=hidden], [type=checkbox], [type=radio], [type=submit], [type=button])";
const wordsIn = (form: HTMLFormElement): Field[] =>
  all<Field>(WORDS, form).filter(({ value, defaultValue }) => value && value !== defaultValue);
/** Those that are kept on this device until they are sent (drafts.browser.ts). */
const isKept = (form: HTMLFormElement): boolean => all<Field>("[data-draft]", form).some(({ value }) => value);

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
  const stands = form.isConnected && form.getClientRects().length > 0;
  // What is kept leads through the signing in and back: the words are in their field again there.
  if (!written || (answer && (isKept(form) || !stands))) sayWhy(answer, isKept(form));
  else if (!stands) say(t.unsentThere, make("a", { href: from }, t.show));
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
