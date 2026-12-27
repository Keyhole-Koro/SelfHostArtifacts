/**
 * Loaded at the end of every page (serve.ts puts it there). The sandbox keeps a page from doing anything outside its
 * frame, so this asks the screen around it to: to open what a link leads to, to show the page's place in the address bar,
 * to take a comment on what is selected. The screen checks what it is asked (messages.ts).
 *
 * Whoever has the page's public link has a screen around it that only keeps its place. In a tab of its own a page has none.
 */
import { tell } from "../frame/line.browser.ts";
import { passKeysOn, takeKeysBack, tellOfTouches } from "../frame/touch.browser.ts";
import { letLinksBeCarried } from "./carry.browser.ts";
import { showFound } from "./found.browser.ts";
import { leadLinks, openLinks, token } from "./links.browser.ts";
import { markPassages } from "./passages.browser.ts";
import { keepPlace } from "./place.browser.ts";

/** Written before this script (../nav.ts). */
declare const IS_PUBLIC: boolean;

const isInFrame = window.parent !== window;
if (isInFrame && !IS_PUBLIC) {
  openLinks();
  letLinksBeCarried();
  tellOfTouches();
  passKeysOn();
  takeKeysBack();
  markPassages();
  showFound();
} else {
  leadLinks(isInFrame, IS_PUBLIC);
}
if (isInFrame) {
  tell({ type: "artifact:here", at: location.pathname + location.search });
  keepPlace();
  // The token says that this is the page which the screen has opened: it tells no other what people have commented on.
  const ready = () => tell({ type: "artifact:ready", token });
  if (document.readyState === "complete") ready();
  else window.addEventListener("load", ready);
}
