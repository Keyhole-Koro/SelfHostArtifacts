/**
 * The card at a passage of the page: what is said about it, where it is said about. The address names the thread
 * (?thread=<id>), and the server draws the card for it beside the stage (screens/page-talk.ts). This takes it onto the
 * desk, to where the page says that the passage is, and keeps it there while the page scrolls. On a phone it is a sheet
 * at the lower edge, and the page scrolls the passage into what the sheet leaves of it.
 *
 * The page in the frame is anybody's: it says where a passage is, and that it was pressed, and nothing else. What a card
 * holds comes from the server alone, for threads that the server has named.
 */
import { type Box, DRAFT, LONGEST, type Quote } from "../../render/messages.ts";
import { find } from "../../ui/dom.browser.ts";
import { isBegun, keepWith, keptWith, restoreDrafts } from "../../ui/drafts.browser.ts";
import { fitAll } from "../../ui/fit.browser.ts";
import { morph } from "../../ui/frame/morph.browser.ts";
import { say } from "../../ui/frame/toast.browser.ts";
import { goTo, showPart, stepHere } from "../../ui/go.browser.ts";
import type { Lang } from "../../ui/lang.ts";
import { stayAboveKeyboard } from "../editor/keyboard.browser.ts";
import { isReaders, readerActs, type Stage } from "./stage.browser.ts";
import { PAGE_SCRIPT_WORDS } from "./words.ts";

const t = PAGE_SCRIPT_WORDS[document.documentElement.lang as Lang];

/** Where the card is a sheet. */
const phone = matchMedia("(max-width: 700px)");

/** How far the card keeps from the passage, and from the edge of the page. */
const GAP = 8;
const EDGE = 12;
const WIDTH = 360;
/** How far the menu of a comment opens from its button. */
const MENU_GAP = 6;
/** As high as what is in it, up to this, and to this share of the page's height. */
const HIGHEST = 480;
const SHARE = 0.7;
/** No place in a window is further out. */
const FAR = 100_000;
/** For so many pictures a passage has not moved when it rests. */
const RESTS = 2;
/** What somebody writes in. */
const FIELDS = "input, textarea, select, [contenteditable]";

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const within = (value: number, least: number, most: number): number => Math.max(least, Math.min(value, most));

/** A box that a page has told of, if it is one. */
export function boxOf(told: unknown): Box | undefined {
  const { x, y, width, height } = Object(told) as Partial<Record<string, unknown>>;
  if (!isNumber(x) || !isNumber(y) || !isNumber(width) || !isNumber(height)) return undefined;
  return {
    x: within(x, -FAR, FAR),
    y: within(y, -FAR, FAR),
    width: within(width, 0, FAR),
    height: within(height, 0, FAR),
  };
}

/** Sets a property of a style when it is another one: the browser lays out anew for each that is set. */
function style(one: HTMLElement, name: "left" | "top" | "bottom" | "width" | "maxHeight", value: string): void {
  if (one.style[name] !== value) one.style[name] = value;
}

export interface Card {
  /** Opens the card of a thread at its passage. */
  open(thread: string): void;
  /** Opens a card at what is selected in the page, in which one begins a thread about these words. */
  write(words: string): void;
  isWriting(): boolean;
}

export function keepCard(stage: Stage, passages: () => Quote[]): Card {
  /** Where the passage of the open card is: its last line, and how far up it begins. */
  let place: (Box & { top: number }) | undefined;
  let side: "under" | "above" = "under";
  /** What had the focus before the card: the page, or something on the screen. */
  let before: Element | null = null;
  /**
   * On a phone the card came with a step in the history, which its closing takes back. A step that a card to write in
   * has left, where the page was loaded anew since, is that of the next card.
   */
  let stepped = phone.matches && history.state?.card === DRAFT;
  /** The card that is asked for will be such a step, once the address names it. */
  let steps = false;
  /** The thread that was pressed last, until the site is asked for its card: before the next picture, and once. */
  let wanted: string | undefined;
  /** A form of the card is on its way: what comes of it is what the reader has said. */
  let sent = false;
  /** For how many pictures the passage has been where it is, and whether the card has shown at it. */
  let still = 0;
  let shows = false;
  /** The page hears what the screen says, and what it knows of the card. */
  let hears = false;
  let toldPage = "";
  /** The comment beside the page that comes into sight as soon as it is there. */
  let awaited = "";
  let keyboard: AbortController | undefined;
  let looking = 0;

  const card = () => stage.area.querySelector<HTMLElement>(":scope > .remark");
  const threadOf = (one: HTMLElement): string => one.dataset["card"] ?? "";
  /** It was pressed, and the server has not drawn it yet. */
  const isComing = (one: HTMLElement): boolean => "coming" in one.dataset;
  /** The thread that the address names, and the answer in it that is meant, as where a notification leads. */
  const named = () => new URLSearchParams(location.search).get("thread");
  const meant = () => new URLSearchParams(location.search).get("answer");
  /** The address with the card of another thread, or with none: no answer is meant there. */
  const addressWith = (thread: string | null): string => {
    const url = new URL(location.href);
    if (thread) url.searchParams.set("thread", thread);
    else url.searchParams.delete("thread");
    url.searchParams.delete("answer");
    return url.pathname + url.search + url.hash;
  };
  const highest = () => Math.min(HIGHEST, Math.round(stage.open.frame.offsetHeight * SHARE));

  /** The card in which somebody begins a thread, as the server keeps it ready (screens/page-talk.ts). */
  const NEW = "template[data-new-card]";
  const newOne = (): HTMLElement => find(".remark", document.importNode(find<HTMLTemplateElement>(NEW).content, true));
  const quoteIn = (one: HTMLElement) => find<HTMLInputElement>("input[name=quote]", one);
  const fieldIn = (one: HTMLElement) => find<HTMLTextAreaElement>("textarea", one);
  /** Under this name the passage is kept beside what is written about it, until that is sent or put away. */
  const PASSAGE = "passage";
  /** And under this one, that more was selected than a passage can be: the card says so (`.cut` in page-talk.ts). */
  const CUT = "cut";
  const sayCut = (one: HTMLElement) => {
    find(".cut", one).hidden = !keptWith(fieldIn(one), CUT);
  };

  // --- Where it is ---

  /** Tells the page at which passage the card is, and how much room it needs there. */
  function tellPage(keys = false): void {
    if (!hears) return;
    const one = card();
    // Under a hand that pulls it, it is every height on its way to another: the page waits for the one that it gets.
    if (one?.classList.contains("pulled")) return;
    const below = !!one && phone.matches;
    const room = one ? (below ? one.offsetHeight : highest()) : 0;
    const id = one ? threadOf(one) : undefined;
    const now = JSON.stringify([id, room, below]);
    if (now === toldPage) return;
    toldPage = now;
    const words = one && id === DRAFT ? quoteIn(one).value : undefined;
    stage.tell({ type: "artifact:card", id, room, below, ...(words && { words }), ...(keys && { keys }) });
  }

  /** Puts the card under the last line of its passage, or above the passage where there is no room under it. */
  function lay(): void {
    const one = card();
    if (!one) return;
    const page = stage.open.frame;
    if (phone.matches) {
      for (const name of ["left", "top", "bottom", "width", "maxHeight"] as const) style(one, name, "");
      one.classList.add("placed");
      return;
    }
    const width = Math.min(WIDTH, page.offsetWidth - 2 * EDGE);
    style(one, "width", `${width}px`);
    style(one, "maxHeight", `${highest()}px`);
    // It shows once its passage rests: the page says where that is a picture later, and may be on its way to it.
    shows ||= !!place && still >= RESTS;
    // It belongs to the page: where a paper covers that, there is no place for it.
    const isAt = shows && !!place && page.style.visibility !== "hidden";
    one.classList.toggle("placed", isAt);
    if (!place || !isAt) return;
    const height = one.offsetHeight;
    const [under, above] = [place.y + place.height + GAP, place.top - GAP];
    const [fitsUnder, fitsAbove] = [under + height <= page.offsetHeight - EDGE, above - height >= EDGE];
    if (side === "under" && !fitsUnder && fitsAbove) side = "above";
    else if (side === "above" && !fitsAbove && fitsUnder) side = "under";
    style(one, "left", `${page.offsetLeft + within(place.x, EDGE, page.offsetWidth - width - EDGE)}px`);
    style(one, "top", side === "under" ? `${page.offsetTop + under}px` : "auto");
    // From its lower edge it grows upwards, and the passage stays in sight.
    style(one, "bottom", side === "above" ? `${stage.area.clientHeight - page.offsetTop - above}px` : "auto");
  }

  /**
   * The menu of a comment opens over the card, under its button, or above it where the page ends: in the thread, which
   * scrolls, it would be cut. It closes when its comment has scrolled out of the card.
   */
  function layMenu(): void {
    const thread = card()?.querySelector(".said");
    const menu = thread?.querySelector<HTMLDetailsElement>("details[data-menu][open]");
    const pop = menu?.querySelector<HTMLElement>(":scope > .pop");
    const button = menu?.querySelector(":scope > summary");
    if (!thread || !menu || !pop || !button) return;
    const [at, seen] = [button.getBoundingClientRect(), thread.getBoundingClientRect()];
    if (at.bottom < seen.top || at.top > seen.bottom) {
      menu.open = false;
      return;
    }
    // Inside the page: what stands around that lies above it.
    const room = stage.area.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = pop;
    const fitsUnder = at.bottom + MENU_GAP + height <= room.bottom - EDGE;
    const top = fitsUnder ? at.bottom + MENU_GAP : Math.max(room.top + EDGE, at.top - MENU_GAP - height);
    const left = within(at.right - width, room.left + EDGE, Math.max(room.left + EDGE, room.right - EDGE - width));
    style(pop, "left", `${left}px`);
    style(pop, "top", `${top}px`);
    // Something around it may be what it is placed in, as while the keyboard of a phone is up (keyboard.browser.ts).
    const got = pop.getBoundingClientRect();
    if (Math.abs(got.left - left) > 0.5) style(pop, "left", `${2 * left - got.left}px`);
    if (Math.abs(got.top - top) > 0.5) style(pop, "top", `${2 * top - got.top}px`);
  }

  /** How high the thread was when it was looked at last, and whether it was scrolled to its end. */
  let end: { high: number; isAt: boolean } | undefined;
  /**
   * A thread that is at its end stays there when it gets another height: the keyboard of a phone comes up, the names
   * for an "@" take their room, the sheet is pulled. The newest comment is the one that is being answered.
   */
  function keepEnd(): void {
    const said = card()?.querySelector(":scope > .said");
    if (!said) {
      end = undefined;
      return;
    }
    const high = said.clientHeight;
    if (end?.isAt && high !== end.high) said.scrollTop = said.scrollHeight;
    end = { high, isAt: said.scrollTop > 0 && said.scrollHeight - said.scrollTop - high < 2 };
  }

  /** Before every picture that the browser draws: the page may have got another place, and the card another height. */
  function look(): void {
    looking = 0;
    if (stage.over.aborted || !card()) return;
    if (wanted) ask(wanted);
    still++;
    lay();
    keepEnd();
    layMenu();
    tellPage();
    looking = requestAnimationFrame(look);
  }
  stage.over.addEventListener("abort", () => cancelAnimationFrame(looking));

  stage.hears("artifact:place", (told) => {
    const one = card();
    if (!one || told["id"] !== threadOf(one)) return;
    const { x, y, width, height, top } = told;
    if ([x, y, width, height, top].every((value) => value === undefined)) {
      // The words are not in the page as it is now: the thread is among all of them, beside the page.
      put(undefined);
      if (threadOf(one) === DRAFT) leave();
      else toPanel(threadOf(one));
      return;
    }
    // What is no place leaves the card where it is. The next picture has it at its place (look).
    const box = boxOf(told);
    if (!box || !isNumber(top)) return;
    place = { ...box, top: within(top, -FAR, FAR) };
    still = 0;
  });
  // The page loads anew, or another version of it. It is told of the card once it knows the passages.
  stage.when("opened", () => {
    [hears, toldPage, place, shows] = [false, "", undefined, false];
  });
  stage.when("ready", () => {
    hears = true;
    tellPage();
    goOn();
  });

  // --- What is in it ---

  /** Puts a card onto the desk, in the place of the one that is there, or takes that one away. */
  function put(one: HTMLElement | undefined): void {
    const old = card();
    if (old === one) return;
    const hadFocus = !!old?.contains(document.activeElement);
    if (!old) before = document.activeElement;
    // What was begun in it is kept, for the next passage. This passage is not its passage any more.
    if (old && threadOf(old) === DRAFT) for (const what of [PASSAGE, CUT]) keepWith(fieldIn(old), what);
    old?.remove();
    [place, side, shows, end] = [undefined, "under", false, undefined];
    keyboard?.abort();
    keyboard = undefined;
    // One that takes the place of another does not come up from the lower edge again, as the first does on a phone.
    stage.area.classList.toggle("swapped", !!old && !!one);
    if (one) {
      stage.area.append(one);
      keyboard = new AbortController();
      if (phone.matches) stayAboveKeyboard(keyboard.signal);
      restoreDrafts(one);
      fitAll(one);
      lay();
      if (hadFocus) focusOn(one);
      looking ||= requestAnimationFrame(look);
    } else if (hadFocus && before instanceof HTMLElement && before.isConnected) {
      before.focus({ preventScroll: true });
      // The page gives the keys to the passage: the frame knows no more what had them in it.
      tellPage(before === stage.open.frame);
    }
    tellPage();
  }
  const focusOn = (one: HTMLElement) => {
    one.tabIndex = -1;
    one.focus({ preventScroll: true });
  };

  /** What the server has drawn for the address takes the place of what is on the desk, or changes it where it differs. */
  function take(): void {
    let drawn = stage.box.parentElement?.querySelector<HTMLElement>(":scope > .remark");
    const [old, id] = [card(), named()];
    // A passage was pressed after this was asked for, and its card is not asked for yet (look): that one comes, and
    // what the server has drawn for the one before is no answer to it.
    if (drawn && old && wanted === threadOf(old) && wanted !== threadOf(drawn)) {
      drawn.remove();
      drawn = undefined;
    }
    const [at, isSent] = [old && threadOf(old), sent];
    sent = false;
    // The address names the card that was asked for: the step that led to it is there.
    stepped ||= steps && !!id;
    steps = false;
    if (drawn && old && at === threadOf(drawn)) {
      const said = old.querySelector(".said");
      const comments = old.querySelectorAll(".comment").length;
      const comes = isComing(old);
      // The server knows nothing of how high the reader has pulled it.
      for (const kept of ["high", "pulled"]) drawn.classList.toggle(kept, old.classList.contains(kept));
      morph(old, drawn);
      drawn.remove();
      restoreDrafts(old);
      fitAll(old);
      lay();
      // What the reader has just sent stands at the end of the thread, above the field. What others say meanwhile comes
      // below what is read, and moves nothing.
      if (isSent && said && old.querySelectorAll(".comment").length > comments) said.scrollTop = said.scrollHeight;
      if (comes) showNewest(old);
    }
    // One that somebody writes in stays until they send it, or close it.
    else if (old && at === DRAFT && !isSent) drawn?.remove();
    else if (drawn) {
      put(drawn);
      showNewest(drawn);
    }
    // The address names it and the server has not drawn it: it has no place. Or it is named no more, and not on its way.
    else if (old && at !== DRAFT && (id === at || !isComing(old))) put(undefined);
    if (old && !card()) stepped = false;
    showMeant();
    // The address names a thread that has no place in the page.
    // The screen with all of them is on its way: there it is shown.
    if (id && !drawn && !card()) {
      wasRead = at === id;
      toPanel(id);
      return;
    }
    if (!awaited) return;
    const comment = document.getElementById(awaited.slice(1));
    if (!comment) return;
    const fold = comment.closest("details");
    if (fold) fold.open = true;
    // Its card was open a moment ago: somebody else has settled it.
    if (fold && wasRead) say(t.threadSettled);
    showPart(awaited);
    awaited = "";
    wasRead = false;
  }
  // With the screen comes what the server has drawn for its address. A version that is opened later says nothing new of
  // the thread: the page tells where the passage is in it, or that it is gone.
  let isTaken = false;
  stage.when("opened", () => {
    if (!isTaken) take();
    isTaken = true;
  });
  stage.when("told", take);
  for (const type of ["submit", "unsent", "refused"])
    document.addEventListener(
      type,
      ({ target }) => {
        if (card()?.contains(target as Node)) sent = type === "submit";
      },
      { capture: true, signal: stage.over },
    );

  /** The thread that is shown beside the page was read in its card until now. */
  let wasRead = false;
  /** Shows a thread among all of them, beside the page: the answer in it that is meant, or its beginning. */
  function toPanel(thread: string): void {
    awaited = `#c-${(thread === named() && meant()) || thread}`;
    goTo(`${stage.path}?comments=1`, "replace");
  }

  /**
   * A thread that is longer than its card opens at its end: one comes back to a thread for what is new in it, which
   * stands above the field. Its beginning is a scroll away, and the edge of the thread says that there is more. Only as
   * it opens: what comes while somebody reads moves nothing.
   */
  function showNewest(one: HTMLElement): void {
    const said = one.querySelector(":scope > .said");
    if (said) said.scrollTop = said.scrollHeight;
  }

  /** The answer that was brought into sight last, with its thread: once for each that an address names. */
  let shown = "";
  /**
   * The answer that the address means is in sight in its thread, which may be longer than the card: the server marks it
   * (ui/comment.ts), and the mark goes by itself.
   */
  function showMeant(): void {
    const one = card();
    const answer = one?.querySelector<HTMLElement>(".comment.meant");
    const said = one?.querySelector<HTMLElement>(":scope > .said");
    const now = answer && one ? `${threadOf(one)} ${meant()}` : "";
    if (now === shown) return;
    shown = now;
    if (!answer || !said) return;
    // Only the thread scrolls: the card stays at its passage, and the page where it is.
    const [box, room] = [answer.getBoundingClientRect(), said.getBoundingClientRect()];
    if (box.bottom > room.bottom)
      said.scrollTop += Math.min(box.top - room.top - EDGE, box.bottom - room.bottom + EDGE);
    else if (box.top < room.top) said.scrollTop += box.top - room.top - EDGE;
  }

  // --- It comes and goes ---

  /** What the server keeps ready for a card that is on its way (screens/page-talk.ts): its top line. */
  function shell(thread: string, count: number): HTMLElement {
    const { content } = find<HTMLTemplateElement>("template[data-coming-card]");
    const one = find(".remark", document.importNode(content, true));
    one.dataset["card"] = thread;
    // The room of a short thread, so that little moves when the thread is there.
    one.dataset["coming"] = count > 1 ? "more" : "";
    find("h2", one).textContent = t.comments(count);
    return one;
  }

  function open(thread: string): void {
    const passage = passages().find(({ id }) => id === thread);
    const old = card();
    if (!passage || (old && threadOf(old) === thread)) return;
    // The keys go to the card, unless they are at work in a field of the screen: a page may say this while one writes.
    const writes = !!document.activeElement?.matches(FIELDS) && !old?.contains(document.activeElement);
    // At once: what is said comes with the answer of the server.
    const one = shell(thread, passage.count);
    put(one);
    if (!writes) focusOn(one);
    wanted = thread;
  }
  /** Asks the site for the card that was pressed last: of many that a page tells of at once, for one. */
  function ask(thread: string): void {
    wanted = undefined;
    const one = card();
    if (!one || threadOf(one) !== thread) return;
    // On a phone the way back closes it, like every sheet there. From card to card is no step.
    steps = phone.matches && !named() && !stepped;
    goTo(addressWith(thread), steps ? "push" : "replace");
  }
  // Nothing is on its way any more (ui/frame/turn.browser.ts): a card that has not come by now does not come.
  document.addEventListener(
    "rested",
    () => {
      const one = card();
      if (!one || !isComing(one) || wanted) return;
      steps = false;
      put(undefined);
      leave();
    },
    { signal: stage.over },
  );

  function write(words: string): void {
    const one = newOne();
    quoteIn(one).value = words;
    find<HTMLInputElement>("input[name=back]", one).value = addressWith(null);
    wanted = undefined;
    put(one);
    keepWith(fieldIn(one), PASSAGE, words);
    fieldIn(one).focus({ preventScroll: true });
    // It stands in the place of the card that the address names, and so the address names none.
    if (named()) goTo(addressWith(null), "replace");
    if (!phone.matches || stepped) return;
    stepped = true;
    stepHere({ card: DRAFT });
  }
  // The page has marked more than was selected, where only so the words are found at their place: the comment is about
  // what is marked.
  stage.hears("artifact:passage", ({ text, cut }) => {
    const one = card();
    if (!one || threadOf(one) !== DRAFT || typeof text !== "string" || !text.trim()) return;
    quoteIn(one).value = text.slice(0, LONGEST);
    keepWith(fieldIn(one), PASSAGE, quoteIn(one).value);
    // The page says it of what was just selected. Of words that were kept, it is known from then.
    if (typeof cut === "boolean") keepWith(fieldIn(one), CUT, cut ? "1" : undefined);
    sayCut(one);
  });
  /**
   * Whoever has begun to write about a passage, and has loaded the page anew or been elsewhere since, goes on where they
   * were: the card stands at the passage again, with what they wrote. What they have put away does not come by itself.
   */
  function goOn(): void {
    if (card() || named() || !document.querySelector(NEW)) return;
    const field = fieldIn(newOne());
    const words = keptWith(field, PASSAGE);
    if (!words) return;
    // Nothing is written about it: there is nothing to go on with.
    if (isBegun(field.dataset["draft"]!)) write(words);
    else for (const what of [PASSAGE, CUT]) keepWith(field, what);
  }
  // The way back, or forward: the card goes at once, like every sheet. What else is new the server says a moment later.
  addEventListener(
    "popstate",
    () => {
      const one = card();
      const isStep = history.state?.card === DRAFT;
      // A step that a card to write in has left is that of the next card.
      if (!one) stepped = phone.matches && isStep;
      if (!one || (threadOf(one) === DRAFT ? isStep : named() === threadOf(one))) return;
      stepped = false;
      put(undefined);
    },
    { signal: stage.over },
  );

  /** Takes the card away, and the thread out of the address. */
  function close(): void {
    const one = card();
    if (!one) return;
    wanted = undefined;
    put(undefined);
    leave(isComing(one));
  }
  /** `asked`: the site is asked for the card, whose address is not there yet. */
  function leave(asked = false): void {
    const wasStep = stepped;
    [stepped, steps] = [false, false];
    if (wasStep) history.back();
    else if (named() || asked) goTo(addressWith(null), "replace");
  }

  // Whoever writes in a card that has gone out of sight with its passage sees both again.
  document.addEventListener(
    "keydown",
    ({ target }) => {
      const one = card();
      if (!one?.contains(target as Node) || !one.classList.contains("placed") || phone.matches) return;
      const [box, room] = [one.getBoundingClientRect(), stage.area.getBoundingClientRect()];
      if (box.top >= room.top && box.bottom <= room.bottom) return;
      toldPage = "";
      tellPage();
    },
    { signal: stage.over },
  );

  // Its close button, and the upper edge by which a sheet is pulled down, are links for whoever has no script.
  document.addEventListener(
    "click",
    (event) => {
      const link = (event.target as Element).closest?.(".remark :is([data-close], .grab)");
      if (!link || !stage.area.contains(link)) return;
      event.preventDefault();
      close();
    },
    { capture: true, signal: stage.over },
  );
  // Escape closes it also when the keys go to the page, and so does a press anywhere else in the page. The page says
  // both, which is anybody's: neither closes the card under the hands of whoever writes in it.
  stage.hears("artifact:key", ({ key }) => {
    if (key === "Escape" && isReaders(stage.open.frame)) close();
  });
  stage.hears("artifact:elsewhere", () => {
    if (readerActs()) close();
  });

  return { open, write, isWriting: () => !!card() && threadOf(card()!) === DRAFT };
}
