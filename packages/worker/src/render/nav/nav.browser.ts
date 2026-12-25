/**
 * Loaded at the end of every page that is open in the viewer or in a paper (serve.ts puts it there). The sandbox keeps
 * a page from doing anything outside its frame, so this asks the screen around it to: to open what a link leads to, to
 * show the page's place in the address bar, to take a comment on what is selected. The screen checks what it is asked
 * (messages.ts). A page in a tab of its own has no screen around it, and this does nothing.
 */
import { tell } from "../frame/line.browser.ts";
import { passKeysOn, tellOfTouches } from "../frame/touch.browser.ts";
import { letLinksBeCarried } from "./carry.browser.ts";
import { openLinks, token } from "./links.browser.ts";
import { markPassages } from "./passages.browser.ts";
import { keepPlace } from "./place.browser.ts";

if (window.parent !== window) {
  openLinks();
  letLinksBeCarried();
  tellOfTouches();
  passKeysOn();
  keepPlace();
  markPassages();
  // The token says that this is the page which the viewer has opened: it tells no other what people have commented on.
  const ready = () => tell({ type: "artifact:ready", token });
  if (document.readyState === "complete") ready();
  else window.addEventListener("load", ready);
}
