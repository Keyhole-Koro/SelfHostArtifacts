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
import { type Open, readerActs, type Stage } from "./stage.browser.ts";

/** The fragments that are none of the page's: they bring a sheet up, or lead to a comment. */
const isOurs = (hash: string): boolean => !!document.getElementById(hash.slice(1))?.matches(".sheet, .comment");

/** What of our own a step in the history has with it. */
interface Kept {
  spot?: number;
  /** The file of the page that the reader was in, if not the one that it opens with. */
  file?: string;
}
const kept = (): Kept => (history.state as Kept | null) ?? {};

/** So long a file has to say that it is there, after the browser has. Else the page opens with its first file. */
const SAYS_SO_WITHIN = 1500;

/**
 * How often something may be done: `most` times at once, and once more every `ms` after that. Gives what takes one of
 * them, if there is one left.
 */
function allowance(most: number, ms: number): () => boolean {
  let [left, since] = [most, Date.now()];
  return () => {
    const more = Math.floor((Date.now() - since) / ms);
    if (more > 0) [left, since] = [Math.min(most, left + more), since + more * ms];
    if (left < 1) return false;
    left--;
    return true;
  };
}
/**
 * A page says where it is as often as it likes, and the screen writes that into the history of the browser. Safari
 * lets a screen write there a hundred times in half a minute, and refuses the next: that would be a link of the screen
 * itself, if a page had used them up. So what a page says is written twenty times at once and then once a second, the
 * last of it a moment late; and it gets five steps at once for the presses of its reader, then one every two seconds.
 */
const PLACES = [20, 1000] as const;
const STEPS = [5, 2000] as const;

/**
 * The file of a page that its frame says it is `at`, if that is another one than the page opens with. The page is
 * anybody's, and so is what it says: this is the address of a file of this very page, or nothing.
 */
export function fileAt({ base, entry }: Pick<Open, "base" | "entry">, at: unknown): string | undefined {
  if (typeof at !== "string" || at.length > 1000 || !at.startsWith(base) || /[\\\s#]/.test(at)) return undefined;
  const { origin, pathname, search } = new URL(at, location.origin);
  if (origin !== location.origin || pathname + search !== at || at === entry) return undefined;
  return at.slice(base.length) || undefined;
}

export function keepPlace(stage: Stage): void {
  stage.hash = isOurs(location.hash) ? "" : location.hash;
  // Where the reader was in another version of the page a moment ago, or at this step of the history.
  let spot = stage.spot ?? kept().spot;
  stage.spot = spot;
  let file = stage.file ?? kept().file;
  stage.file = file = typeof file === "string" ? file : undefined;
  /** Another screen may be on its way, with its own address. */
  const isHere = () => location.pathname === stage.path;
  /** Whether the address can name a place in the page: what is up has its own place in it. */
  const hasRoom = () => !isOurs(location.hash) && !document.querySelector(".sheet:target");
  /** `named`: the place in the page that the address names is another one now. */
  const note = (named = false) => {
    if (!isHere()) return;
    const url = new URL(location.href);
    if (!url.hash || (named && hasRoom())) url.hash = stage.hash;
    try {
      history.replaceState({ ...kept(), spot, file } satisfies Kept, "", url);
    } catch {
      // The browser lets a screen do this only so often (Safari). The next time is soon enough.
    }
  };
  const [mayNote, mayStep] = [allowance(...PLACES), allowance(...STEPS)];
  let late: ReturnType<typeof setTimeout> | undefined;
  /** The reader has pressed something on the screen: where the page says it is next, they may be about to leave. */
  let isAsked = false;
  /** Writes what the page has said of its place: now, or with what it says next, a moment later. */
  const noteSaid = () => {
    if (isAsked || (late === undefined && mayNote())) return noteNow();
    late ??= setTimeout(() => {
      late = undefined;
      noteSaid();
    }, PLACES[1]);
  };
  const noteNow = () => {
    clearTimeout(late);
    [late, isAsked] = [undefined, false];
    if (!stage.over.aborted) note(true);
  };
  // What waits is written before a press on the screen leads on, to another step that knows nothing of it.
  for (const press of ["pointerdown", "keydown"])
    addEventListener(
      press,
      ({ isTrusted }) => {
        if (!isTrusted) return;
        if (late !== undefined) noteNow();
        isAsked = true;
      },
      { capture: true, signal: stage.over },
    );
  const push = (url: URL) => {
    try {
      history.pushState(file === undefined ? null : ({ file } satisfies Kept), "", url);
    } catch {
      // As without a step: the place is kept with the step that there is.
    }
  };
  // The place that was handed on belongs to this step from now on.
  if (spot !== kept().spot || file !== kept().file) note();

  const { page } = stage.about;
  // The address asks for a place in the page, of whoever comes to this step for the first time: a part of it, a passage
  // that something was said about, or the words that were looked for (found.browser.ts).
  const asksForPlace =
    spot === undefined &&
    (stage.hash !== "" || new URLSearchParams(location.search).has("thread") || !!stage.box.dataset["find"]);
  // Where somebody has just written in it, unless they are led elsewhere: that may be left from an hour ago, by
  // whoever went away from the editor with the whole window. Where they read before is known anew as soon as the page
  // says it.
  let written = page && !asksForPlace ? placeAt(page, "writer") : undefined;
  if (page) forgetPlace(page);

  let isFirst = false;
  /** How many files have been in the frame since it was opened. */
  let files = 0;
  /**
   * The frame is on its way to the file of another step. What the file before it has said last may be heard only now, and
   * is not about this step. So long, at the most: whatever is in the frame then is what the reader has. A frame that is
   * about to give way to a new one is not heard at all before that has come, unless it is at the file of this step itself.
   */
  let ledUntil = 0;
  const isLed = () => Date.now() < ledUntil;
  /**
   * The screen leads the frame to the file of the step that it is at. A page that is filled in gets a new frame for
   * that: what its text says is saved in the reader's name, so the text is always the first in its frame, and no other
   * file of the page is ever put into a frame that still waits for the text to speak (filling.browser.ts).
   */
  const lead = () => {
    const { base, entry, frame } = stage.open;
    if (stage.about.canFill) {
      ledUntil = Infinity;
      // It may not come, as when the site cannot be reached: then the reader goes on with the frame that there is.
      void stage.showLatest().finally(() => (ledUntil = 0));
      return;
    }
    ledUntil = Date.now() + SAYS_SO_WITHIN;
    frame.contentWindow?.location.replace((file === undefined ? entry : base + file) + stage.hash);
  };
  stage.when("opened", () => {
    isFirst = true;
    [files, ledUntil] = [0, 0];
    const { frame, over } = stage.open;
    // The file that the reader was in may be in the page no longer, as in a newer version of it: then nothing says
    // that it is there, and the page opens as it does for whoever comes to it.
    let isThere = stage.file === undefined;
    stage.hears("artifact:here", () => (isThere = true), over);
    const giveUp = () => {
      if (isThere || over.aborted) return;
      isThere = true;
      stage.file = file = undefined;
      note();
      lead();
    };
    frame.addEventListener("load", () => setTimeout(giveUp, SAYS_SO_WITHIN), { once: true, signal: over });
  });
  const tellSpot = (y: number | undefined, place?: ReturnType<typeof placeAt>) =>
    stage.tell({ type: "artifact:spot", y, place, files: true });
  stage.when("ready", () => {
    if (isLed()) return;
    // Another file of the page, to which a link in it has led, begins at its top, and keeps its place from there.
    tellSpot(isFirst ? spot : undefined, isFirst ? written : undefined);
    isFirst = false;
    written = undefined;
  });
  // The file that the reader is in is kept with the step, as the place in it is: the page itself can keep nothing.
  stage.hears("artifact:here", ({ at }) => {
    const now = fileAt(stage.open, at);
    if (isLed() && now !== file) return;
    ledUntil = 0;
    // The place in the file before it is not a place in this one. The first is the one that the screen has opened.
    if (files++ > 0) stage.spot = spot = undefined;
    stage.file = file = now;
    if (kept().spot !== spot || kept().file !== file) noteSaid();
  });
  // The address of what was opened beside the page says nothing of the place in it.
  stage.when("told", () => note());

  stage.hears("artifact:spot", ({ y, place }) => {
    if (typeof y !== "number" || !Number.isFinite(y) || isLed()) return;
    stage.spot = spot = y;
    if (kept().spot !== spot || kept().file !== file) noteSaid();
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
    // A place of the screen's own is none in the page, whatever the page says.
    if (isOurs(url.hash)) return;
    stage.hash = url.hash;
    // What is up has its own place in the address, and with another one there the style would take it down.
    if (!isHere() || url.href === location.href || !hasRoom()) return;
    if (isStep && mayStep()) push(url);
    else noteSaid();
  };
  // A link in the page leads to another of its files. That is a step, which the screen takes: the frame has none of
  // its own, so that the way back leads here whatever has been on the screen in between.
  stage.hears("artifact:file", ({ at, hash }) => {
    const url = new URL(location.href);
    url.hash = typeof hash === "string" && hash.length <= 2000 ? hash : "";
    // Without a step, the file says that it is there, and is kept with the step that there is.
    if (readerActs() && isHere() && !isOurs(url.hash) && hasRoom() && mayStep()) {
      note();
      stage.file = file = fileAt(stage.open, at);
      stage.spot = spot = undefined;
      stage.hash = url.hash;
      push(url);
    }
    stage.tell({ type: "artifact:go" });
  });
  // On the way back to such a step, the frame is still in the file of the step after it.
  addEventListener(
    "popstate",
    () => {
      const there = typeof kept().file === "string" ? kept().file : undefined;
      if (!isHere() || there === file) return;
      stage.file = file = there;
      stage.spot = spot = kept().spot;
      stage.hash = isOurs(location.hash) ? "" : location.hash;
      [isFirst, files] = [true, 0];
      lead();
    },
    { signal: stage.over },
  );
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
      stage.spot = spot = kept().spot;
      tellSpot(spot);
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
