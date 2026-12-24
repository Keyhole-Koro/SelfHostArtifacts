import { randomId } from "../core/encoding.ts";

/**
 * The line between one of our pages and the document it opens in its frame: the viewer and a page
 * being filled in, an edit page and its editor. What comes through it is saved in the reader's name,
 * so it has to come from that very document. A message from the frame's window alone does not say so:
 * a link in a page, or the browser's Back button, can put a page of someone else there.
 *
 * So the document opens the line itself. It sends one end of a channel, before any link in it can be
 * clicked, and the token of its own address, which nobody else's page knows. Only the first counts.
 */

/** In the frame: opens the line and returns this end of it. */
export const OPEN_LINE = `const openLine = () => {
  const { port1, port2 } = new MessageChannel();
  if (window.parent !== window) window.parent.postMessage({ type: "artifact:line", token: location.pathname.split("/")[2] }, "*", [port2]);
  return port1;
};
`;

/**
 * In our page: hears the document at `token` in `frame`, and returns what to answer with (kept until
 * the line is there). again: the page's address was opened in the frame once more, and has no line.
 */
export const TAKE_LINE = `const takeLine = (frame, token, heard, again) => {
  const early = [];
  let port = null;
  window.addEventListener("message", (e) => {
    const d = e.data || {};
    if (e.source !== frame.contentWindow || d.type !== "artifact:line" || d.token !== token || !e.ports[0]) return;
    if (port) { if (again) again(); return; }
    port = e.ports[0];
    port.onmessage = (m) => heard(m.data || {});
    for (const message of early) port.postMessage(message);
  });
  return (message) => { if (port) port.postMessage(message); else early.push(message); };
};
`;

/** In our page: shows the address it gave its frame again, at the place in the address bar. The history stays as it is. */
export const START_AGAIN = `const startAgain = (frame) => {
  const address = new URL(frame.getAttribute("src"), location.href);
  address.hash = location.hash;
  frame.contentWindow.location.replace(address.href);
};
`;

/**
 * What an address in the frame that has run out says to our page. The Back button opens the frame at the
 * address it had on an earlier visit, which may be more than ten minutes ago.
 */
export const RAN_OUT = `parent.postMessage({ type: "artifact:ran-out" }, "*");`;

const startFrame = (again: string) => `{
  ${START_AGAIN}const f = document.querySelector("iframe"), way = (performance.getEntriesByType("navigation")[0] || {}).type;
  if (location.hash || ${again}) f.src = f.getAttribute("src") + location.hash;
  let once = false;
  window.addEventListener("message", (e) => {
    if (e.source !== f.contentWindow || once || !e.data || e.data.type !== "artifact:ran-out") return;
    once = true;
    startAgain(f);
  });
}`;

/**
 * Runs right after a frame, before its first page has loaded: the #fragment in the address bar goes
 * into it. After a reload Firefox alone would open what the frame showed before, an older version by
 * now, and is told again what to show (Safari would forget the reader's place in it for that).
 */
export const START_FRAME = startFrame(`(way === "reload" && navigator.userAgent.includes("Firefox/"))`);

/**
 * The same for a frame whose text is saved from here. When the reader comes back to this page, too,
 * the browser may open again what the frame showed last: an older version, whose text would be saved
 * over the newer one, or someone else's page. Chrome and Safari look that up by the frame's name, so
 * it gets a new one each time (freshName); Firefox has to be told again.
 */
export const START_FRESH_FRAME = startFrame(`(way && way !== "navigate")`);
export const freshName = randomId;
