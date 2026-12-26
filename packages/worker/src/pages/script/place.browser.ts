/**
 * Where the reader is in the page (render/nav/place.browser.ts). The page's #fragment is in the address bar, so that a
 * link to it or a reload opens the page at the same place. How far it is scrolled is kept with each step in the history
 * of the browser, and so are the steps themselves: the frame of a page that one has left could not take them back.
 *
 * The editor of the page is another screen with the same words. It opens where the reader is (places.browser.ts), and
 * whoever comes back from it finds the page where they wrote.
 */

import { placeIn } from "../../render/preview/pressed.ts";
import { on } from "../../ui/dom.browser.ts";
import { isPageItself, pageOfPath } from "../papers/items.ts";
import { forgetPlace, placeAt, keepPlace as rememberPlace } from "./places.browser.ts";
import { readerActs, type Stage } from "./stage.browser.ts";

/** The fragments that are none of the page's: they bring a sheet up, or lead to a comment. */
const isOurs = (hash: string): boolean => !!document.getElementById(hash.slice(1))?.matches(".sheet, .comment");

/** What of our own a step in the history has with it. */
interface Kept {
  spot?: number;
}
const kept = (): Kept => (history.state as Kept | null) ?? {};

export function keepPlace(stage: Stage): void {
  stage.hash = isOurs(location.hash) ? "" : location.hash;
  let { spot } = kept();
  /** Another screen may be on its way, with its own address. */
  const isHere = () => location.pathname === stage.path;
  const note = () => {
    if (!isHere()) return;
    const url = new URL(location.href);
    if (!url.hash) url.hash = stage.hash;
    history.replaceState({ ...kept(), spot } satisfies Kept, "", url);
  };

  const { page } = stage.about;
  // Where somebody has just written in it. Where they read before is known anew as soon as the page says it.
  let written = page ? placeAt(page, "writer") : undefined;
  if (page) forgetPlace(page);

  let isFirst = false;
  stage.when("opened", () => {
    isFirst = true;
  });
  stage.when("ready", () => {
    // Another file of the page, to which a link in it has led, begins at its top.
    if (isFirst) stage.tell({ type: "artifact:spot", y: spot, place: written });
    isFirst = false;
    written = undefined;
  });
  // The address of what was opened beside the page says nothing of the place in it.
  stage.when("told", note);

  stage.hears("artifact:spot", ({ y, place }) => {
    if (typeof y !== "number" || !Number.isFinite(y)) return;
    spot = y;
    note();
    if (!page) return;
    const read = placeIn(place);
    if (read) rememberPlace(page, read, "reader");
    else forgetPlace(page);
  });
  // A page says where it is once it rests. Whoever presses Edit has not waited for that.
  for (const about of ["pointerdown", "click"] as const)
    on(about, 'a[href$="/edit"]', () => stage.tell({ type: "artifact:where" }), stage.over);
  /** The reader is at another place in the page, or has gone there, and can go back from it: that is a step. */
  const isAt = (hash: string, isStep: boolean) => {
    const url = new URL(location.href);
    url.hash = hash;
    stage.hash = url.hash;
    // What is up has its own place in the address, and with another one there the style would take it down.
    if (!isHere() || url.href === location.href || isOurs(url.hash) || document.querySelector(".sheet:target")) return;
    if (isStep) history.pushState(null, "", url);
    else history.replaceState(history.state, "", url);
  };
  // Only somebody who has clicked goes a step further.
  stage.hears("artifact:hash", ({ hash, step }) => {
    if (typeof hash === "string" && hash.length <= 2000) isAt(hash, step === true && readerActs());
  });
  // A link to the page that it is in opens nothing (../papers/frames.browser.ts).
  stage.hears("artifact:navigate", ({ path }) => {
    const item = pageOfPath(path);
    if (!item?.hash || !isPageItself(item, stage.source) || !readerActs()) return;
    stage.tell({ type: "artifact:hash", hash: item.hash });
    isAt(item.hash, true);
  });
  addEventListener(
    "hashchange",
    () => {
      const { hash } = location;
      if (!isHere() || hash === stage.hash || isOurs(hash)) return;
      stage.hash = hash;
      stage.tell({ type: "artifact:hash", hash });
      if (kept().spot === undefined) return;
      ({ spot } = kept());
      stage.tell({ type: "artifact:spot", y: spot });
    },
    { signal: stage.over },
  );

  // A link that opens the page elsewhere leads to the same place in it.
  for (const about of ["pointerdown", "click"] as const)
    on(
      about,
      "a[data-with-place]",
      (link: HTMLAnchorElement) => {
        link.hash = stage.hash;
      },
      stage.over,
    );
}
