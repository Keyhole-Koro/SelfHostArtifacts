/** What the screens put beside the frame that they show a page in. Its first two scripts stand right after the frame. */
import { randomId } from "../core/encoding.ts";

export { default as START_FRAME } from "./frame/start-frame.browser.ts?script";
export { default as START_FRESH_FRAME } from "./frame/start-fresh-frame.browser.ts?script";

/** A name for a frame whose text is saved from the screen: a new one each time (start-fresh-frame.browser.ts). */
export const freshName = randomId;

/** takeLine() of frame/line.browser.ts. It goes with the inline scripts of the screens. */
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

/** startAgain() of frame/start.browser.ts. It goes with the inline scripts of the screens. */
export const START_AGAIN = `const startAgain = (frame) => {
  const address = new URL(frame.getAttribute("src"), location.href);
  address.hash = location.hash;
  frame.contentWindow.location.replace(address.href);
};
`;
