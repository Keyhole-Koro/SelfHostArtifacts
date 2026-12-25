/** What a screen of ours does with the frame that it opens a page in. */
import { find } from "../../ui/dom.browser.ts";
import { arrived } from "../messages.ts";

/** Opens the address that the frame was given once more, at a place in it. The history of the browser stays as it is. */
export function startAgain(frame: HTMLIFrameElement, hash = location.hash): void {
  const address = new URL(frame.getAttribute("src") ?? "", location.href);
  address.hash = hash;
  frame.contentWindow?.location.replace(address.href);
}

/**
 * Runs right after the frame, before its first page has loaded: the #fragment in the address bar goes into it. How the
 * reader has come to this screen says whether the browser has to be told again what the frame shows.
 *
 * The Back button also opens the frame at the address that it had on an earlier visit. That may be more than ten
 * minutes ago, and has run out then: the answer says so, and the frame starts again, once.
 */
export function startFrame(hasToBeToldAgain: (way: NavigationTimingType) => boolean): void {
  const frame = find<HTMLIFrameElement>("iframe");
  const [navigation] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  if (location.hash || (navigation && hasToBeToldAgain(navigation.type)))
    frame.src = frame.getAttribute("src") + location.hash;

  const heard = (e: MessageEvent) => {
    if (e.source !== frame.contentWindow || arrived(e.data)?.type !== "artifact:ran-out") return;
    window.removeEventListener("message", heard);
    startAgain(frame);
  };
  window.addEventListener("message", heard);
}
