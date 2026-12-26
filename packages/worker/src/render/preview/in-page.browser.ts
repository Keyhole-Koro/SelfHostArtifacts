/**
 * Runs before all else in the page that a preview shows (preview.browser.ts). That page is not where its files are, and it
 * is drawn anew with every change: so this gives it those of its files that have been changed, keeps its reader where
 * they are in it, and leads nowhere else. It tells which words somebody presses, for the screen finds where they are written.
 */

import { tell } from "../frame/line.browser.ts";
import { linkAt } from "../frame/link.browser.ts";
import { keepPlace } from "../nav/place.browser.ts";
import { type Pressed, pressedIn } from "./pressed.ts";

/** Written before this script: the texts of the files that are others now, by their addresses. */
declare const CHANGED: Record<string, string>;

const changed = new Map(Object.entries(CHANGED));
const onSite = window.fetch;
window.fetch = async (what, how) => {
  const url = new URL(what instanceof Request ? what.url : what, document.baseURI);
  const text = changed.get(url.origin + url.pathname);
  return text === undefined ? onSite(what, how) : new Response(text);
};
// The browser refuses an address in a page that has none of its own. What else the step is for goes on.
for (const step of ["pushState", "replaceState"] as const) {
  const go = history[step];
  history[step] = (state, title) => go.call(history, state, title);
}
// Until somebody has done something in it, the page does not take the focus: they are writing.
const { focus } = HTMLElement.prototype;
HTMLElement.prototype.focus = function (how) {
  if (navigator.userActivation.hasBeenActive) focus.call(this, how);
};

// To Safari on an iPad a finger has pressed something only if that, or what it is in below the body, listens for it.
const nothing = () => {};
const listen = () => {
  for (const part of document.body.children) part.addEventListener("click", nothing);
};
document.addEventListener("DOMContentLoaded", () => {
  listen();
  new MutationObserver(listen).observe(document.body, { childList: true });
});
// It would show so by a grey ground under all of that.
document.documentElement.style.setProperty("-webkit-tap-highlight-color", "transparent");

// After the page itself, which may have a use for either.
window.addEventListener("submit", (event) => event.preventDefault());
window.addEventListener("click", (event) => {
  if (event.defaultPrevented) return;
  const link = linkAt(event);
  if (link) event.preventDefault();
  const place = link?.getAttribute("href") ?? "";
  if (/^#./.test(place)) location.hash = place;
  else tellWords(event);
});

keepPlace();
window.addEventListener("load", () => tell({ type: "artifact:ready", token: "" }));

/** What is pressed to do something in the page does only that. */
const DOES = "button, input, select, textarea, summary, label, [role=button], [role=tab]";

function tellWords(event: MouseEvent): void {
  const { target } = event;
  if (!(target instanceof Element) || target.closest(DOES) || !getSelection()?.isCollapsed) return;
  const pressed = wordsAt(target, event.clientX, event.clientY);
  if (pressed) tell({ type: "artifact:pressed", ...pressed });
}

function wordsAt(target: Element, x: number, y: number): Pressed | undefined {
  const picture = target instanceof HTMLImageElement ? target.getAttribute("src") : null;
  if (picture) return { words: picture, at: 0, before: 0 };
  const [node, at] = letterAt(x, y) ?? [];
  // Beside all texts of an element, the browser names the nearest one.
  if (!(node instanceof Text) || !node.parentElement?.contains(target)) return undefined;
  return pressedIn(node.data, at!, textsBefore(node));
}

function letterAt(x: number, y: number): [Node, number] | undefined {
  if ("caretPositionFromPoint" in document) {
    const place = document.caretPositionFromPoint(x, y);
    return place ? [place.offsetNode, place.offset] : undefined;
  }
  const range = (document as Document).caretRangeFromPoint(x, y);
  return range ? [range.startContainer, range.startOffset] : undefined;
}

/** What the page shows before this text. */
function* textsBefore(node: Text): Generator<string> {
  const all = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (all.nextNode() && all.currentNode !== node) {
    const text = all.currentNode as Text;
    if (!text.parentElement?.closest("script, style, noscript, textarea")) yield text.data;
  }
}
