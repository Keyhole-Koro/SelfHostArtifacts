import { hear, tell } from "../frame/line.browser.ts";

/**
 * The page's #fragment is in the address bar of the screen around it, too: so a link to the page, or a reload, opens it
 * at the same place, and one that is typed there leads to a place in it.
 */
export function keepPlace(): void {
  let known = location.hash;
  const tellPlace = () => {
    if (location.hash === known) return;
    known = location.hash;
    tell({ type: "artifact:hash", hash: known });
  };
  window.addEventListener("hashchange", tellPlace);
  setInterval(tellPlace, 1000); // no event says that a page has called history.replaceState()

  hear("artifact:hash", ({ hash }) => {
    if (typeof hash !== "string" || hash === location.hash) return;
    const url = new URL(location.href);
    url.hash = hash;
    known = url.hash;
    // A move within this document and never a reload, for which an empty fragment still needs its "#".
    location.replace(url.hash ? url.href : `${url.href}#`);
  });
}
