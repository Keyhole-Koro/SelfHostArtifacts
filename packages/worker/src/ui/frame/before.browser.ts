/**
 * The screens that one has left last, as one left them. The way back shows them at once, as browsers do it with pages, and
 * only then asks what is new in them.
 */
import { all } from "../dom.browser.ts";
import { HAD_FOCUS } from "./focus.browser.ts";

/** A screen: what the browser calls it, and all that stands in the window. */
export interface Look {
  title: string;
  app: Element;
}

const MANY = 12;
/** The last one at the end. */
const before = new Map<string, Look>();
/** One that was drawn with other panes folded (cookies.ts) is another one. */
const nameOf = (address: string) => `${document.cookie} ${address}`;

export const screenBefore = (address: string): Look | undefined => before.get(nameOf(address));

export function keepScreen(address: string, app: Element): void {
  const focused = document.activeElement;
  focused?.setAttribute(HAD_FOCUS, "");
  const copy = app.cloneNode(true) as Element;
  focused?.removeAttribute(HAD_FOCUS);
  copy.querySelector(".toast")?.remove(); // What was done is not said again.
  for (const form of all("[aria-busy]", copy)) form.removeAttribute("aria-busy"); // Its answer comes to the other one.
  // What a script has put there begins anew, with what the server says of it then: an address may have run out.
  for (const own of all("[data-own]", copy)) {
    own.replaceChildren();
    own.setAttribute("data-kept", "");
  }
  before.delete(nameOf(address));
  before.set(nameOf(address), { title: document.title, app: copy });
  if (before.size > MANY) before.delete(before.keys().next().value!);
}
