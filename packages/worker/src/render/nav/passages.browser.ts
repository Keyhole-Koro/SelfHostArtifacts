/**
 * The passages of the page that people comment on: what is selected now, what has comments already (marks.browser.ts),
 * and where the passage is at which the screen has a card open.
 */
import { elementOf, make } from "../../ui/dom.browser.ts";
import { hear, tell } from "../frame/line.browser.ts";
import { linkAt } from "../frame/link.browser.ts";
import { type Box, DRAFT, LONGEST, type Quote } from "../messages.ts";
import {
  areStale,
  buttonOf,
  isWithin,
  light,
  linesOf,
  MARKS,
  mark,
  marksOf,
  type Part,
  passageAt,
  passageOf,
  placeOf,
  STYLE,
  threadsOf,
} from "./marks.browser.ts";

/** What the screen has told last. */
let quotes: Quote[] = [];
/** The thread at whose passage a card is open, */
let open: string | undefined;
/** the one whose passage the reader has asked to see, */
let shown: string | undefined;
/** and the part of the page that they are about to comment on, with its words, */
let draft: Part | undefined;
let drafted = "";
/** with the words that the screen has kept of it, for a page in which nothing is selected. */
let begun = "";
/** What was selected when the screen heard of it last. A press outside the page may take the selection away. */
let picked: Range | undefined;

const calm = matchMedia("(prefers-reduced-motion: reduce)");
const gliding = (): ScrollBehavior => (calm.matches ? "instant" : "smooth");

function draw(): void {
  // Its own marks are no change of the page.
  changes.disconnect();
  mark(quotes, draft);
  light([open, shown]);
  changes.observe(document.body, { childList: true, subtree: true, characterData: true });
  changed = false;
}

/**
 * The script of a page may draw its text after the page has loaded, or draw it anew whenever it likes: the marks follow
 * the page as it is. It is looked at before the next picture, and where the page is.
 */
let changed = false;
const changes = new MutationObserver(() => {
  changed = true;
  watch();
});
/** Not before this: a page that changes all the time is looked at as often as that takes little of its time. */
let free = 0;
/** So many times as long as marking has taken, the page is left alone after it. */
const REST = 10;

/** Marks the passages anew, if the page has changed so that the marks are not right any more. */
function follow(): void {
  if (!changed || performance.now() < free) return;
  changed = false;
  const began = performance.now();
  if (areStale(quotes)) {
    // What somebody is about to comment on is where its words are now.
    if (draft) draft = passageOf(drafted)?.part;
    draw();
    if (open && needs && !hasRoom) makeRoom(open);
  }
  free = performance.now() + REST * (performance.now() - began);
}

export function markPassages(): void {
  document.head.append(make("style", { textContent: STYLE }));
  tellOfSelection();

  hear("artifact:highlight", (message) => {
    if (!Array.isArray(message["quotes"])) return;
    quotes = message["quotes"].filter(isQuote);
    const had = looked;
    looked = !document.querySelector("#doc[aria-busy]");
    if (looked && !had) lookedAt = performance.now();
    // The text of the page has come since the screen named the words of what was begun.
    if (open === DRAFT && !draft) draft = begin();
    draw();
    if (open && needs && !hasRoom) makeRoom(open);
  });
  hear("artifact:focus", ({ id }) => {
    shown = typeof id === "string" ? id : undefined;
    light([open, shown]);
    const place = shown && placeOf(shown);
    if (!place) return;
    const middle = (place.first.y + place.last.y + place.last.height) / 2;
    scrollFrom(shown!, middle - innerHeight / 2);
  });
  hear("artifact:card", ({ id, room, below, keys, words }) => {
    const before = open;
    open = typeof id === "string" ? id : undefined;
    begun = open === DRAFT && typeof words === "string" ? words.slice(0, LONGEST) : "";
    // Whoever has closed the card with the keyboard goes on from its passage.
    if (!open && before && keys === true) buttonOf(before)?.focus({ preventScroll: true });
    const part = open === DRAFT ? (before === DRAFT ? draft : begin()) : undefined;
    if (part !== draft) {
      draft = part;
      draw();
    } else light([open, shown]);
    const needed = typeof room === "number" && room > 0 ? Math.min(room, innerHeight) : 0;
    cover(below === true ? needed : 0);
    needs = open ? [needed, below === true] : undefined;
    if (open) makeRoom(open);
    watch();
  });
  // The window is another one, as when the keyboard of a phone comes up: the passage is in sight in what is left of it.
  addEventListener("resize", () => {
    if (open && needs) makeRoom(open);
  });

  // A press on a marked passage shows what is said about it. Any other one in the page puts an open card away.
  document.addEventListener(
    "click",
    (event) => {
      // Whoever has selected words with this press has not pressed them: the card stays as it is, open or not.
      if (selects()) return;
      const pressed = elementOf(event.target)?.closest<HTMLElement>(MARKS);
      if (pressed) press(pressed, event);
      else if (open && !tapped) tell({ type: "artifact:elsewhere" });
    },
    true,
  );
  // To Safari a finger has pressed only what is made to be pressed, as the marks are: of a tap on any other words, or
  // beside them, it makes no click. So the finger says it itself, when it is lifted where it was put down. One that has
  // scrolled is not lifted for the page: the browser has taken it away (pointercancel).
  let finger: { id: number; x: number; y: number } | undefined;
  let tapped = false;
  document.addEventListener(
    "pointerdown",
    ({ pointerType, pointerId, clientX, clientY }) => {
      tapped = false;
      finger = pointerType === "mouse" ? undefined : { id: pointerId, x: clientX, y: clientY };
    },
    true,
  );
  document.addEventListener("pointercancel", () => (finger = undefined), true);
  document.addEventListener(
    "pointerup",
    ({ pointerId, clientX, clientY, target }) => {
      const put = finger;
      finger = undefined;
      if (!open || put?.id !== pointerId || Math.hypot(clientX - put.x, clientY - put.y) >= STILL) return;
      if (selects() || elementOf(target)?.closest(MARKS)) return;
      tapped = true;
      tell({ type: "artifact:elsewhere" });
    },
    true,
  );
  document.addEventListener(
    "keydown",
    (event) => {
      const pressed = elementOf(event.target);
      if (!(pressed instanceof HTMLElement) || !pressed.matches(`${MARKS}[role=button]`)) return;
      if ((event.key !== "Enter" && event.key !== " ") || event.repeat) return;
      event.preventDefault();
      press(pressed, event);
    },
    true,
  );
  // Escape puts the card away from wherever the keys go, unless the page has done something with it.
  window.addEventListener("keydown", (event) => {
    const within = elementOf(event.target);
    if (!open || event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
    if (!within?.matches("input, textarea, select")) tell({ type: "artifact:key", key: "Escape" });
  });
}

/** A finger that has gone less far than this has stayed where it was put: a hand is never quite still. */
const STILL = 10;

/** The press that is under way has changed what is selected: it is one that selects. */
const selects = (): boolean => !!currentRange() && String(getSelection()) !== before;

function press(pressed: HTMLElement, event: Event): void {
  if (!linkAt(event)) event.stopPropagation(); // one in a link opens what the link leads to as well (links.browser.ts)
  const [id] = threadsOf(pressed);
  if (id) tell({ type: "artifact:comment", id });
}

/**
 * Somebody begins to comment on what is selected: that is the passage, a little more of it where the same words stand
 * earlier in the page too (marks.browser.ts). The screen is told its words. Where nothing is selected, they go on with
 * what they began before the page was loaded: the passage is where the words stand that the screen has kept.
 */
function begin(): Part | undefined {
  const selected = currentRange() ?? picked;
  const chosen = selected && passageAt(selected, LONGEST);
  const passage = selected ? chosen : passageOf(begun);
  getSelection()?.removeAllRanges();
  if (passage) tell({ type: "artifact:passage", text: passage.text, ...(chosen && { cut: chosen.cut }) });
  drafted = passage?.text ?? "";
  return passage?.part;
}

function isQuote(value: unknown): value is Quote {
  const { id, text, count, label } = Object(value) as Partial<Record<string, unknown>>;
  return typeof id === "string" && typeof text === "string" && typeof count === "number" && typeof label === "string";
}

// --- What is selected ---

function currentRange(): Range | undefined {
  const selection = getSelection();
  return selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : undefined;
}

/** What is too much to look at before every picture. */
const TOO_MUCH = 10_000;
/** What the screen knows of the selection, and whether that is where it is. */
let told = "";
let follows = false;
/** The mouse is down: what is selected still grows. */
let held = false;
/** What was selected when the last press began: a press that changes it is one that selects. */
let before = "";

function tellSelection(): void {
  const range = currentRange();
  const all = String(getSelection() ?? "")
    .replace(/\s+/g, " ")
    .trim();
  // Words of the passage whose card is open have that card: no second one is offered on top of it.
  const hasCard = !!range && !!open && open !== DRAFT && all.length <= LONGEST && isWithin(range, open);
  const text = hasCard ? "" : all.slice(0, LONGEST);
  const lines = range && all.length <= TOO_MUCH ? linesOf([...range.getClientRects()]) : undefined;
  follows = !!lines;
  const now = JSON.stringify([text, lines]);
  if (now === told) return;
  told = now;
  picked = text ? range?.cloneRange() : undefined;
  tell({ type: "artifact:selection", text, ...lines });
  watch();
}

function tellOfSelection(): void {
  document.addEventListener("mouseup", () => setTimeout(tellSelection, 0)); // a click ends a selection only after this
  document.addEventListener("keyup", tellSelection);
  // A finger that pulls the ends of what is selected does neither. A mouse that rests while it selects goes on.
  for (const type of ["pointerdown", "pointerup", "pointercancel"] as const)
    document.addEventListener(
      type,
      ({ pointerType }) => {
        held = type === "pointerdown" && pointerType === "mouse";
        if (type === "pointerdown") before = String(getSelection() ?? "");
      },
      true,
    );
  let resting: ReturnType<typeof setTimeout> | undefined;
  document.addEventListener("selectionchange", () => {
    clearTimeout(resting);
    if (!held) resting = setTimeout(tellSelection, 300);
  });
}

// --- Where the passage of the open card is, and what is selected, while the page scrolls or changes ---

/** What the screen knows of the passage. */
let placed = "";
/** The room that the open card needs beside its passage, or `below` it as a sheet, and whether the page has made it. */
let needs: [room: number, below: boolean] | undefined;
let hasRoom = false;
/**
 * The passages have been looked for in the text of the page. One in Markdown draws its text after it has loaded
 * (doc.browser.ts), and says once more that it is ready: until the screen has answered that, no passage is missing.
 */
let looked = false;
let lookedAt = 0;
let watching = 0;

/** Looks before every picture that the browser draws, as long as the screen has something at a place in the page. */
function watch(): void {
  if (!watching) watching = requestAnimationFrame(look);
}
function look(): void {
  watching = 0;
  follow();
  if (follows && !held) tellSelection();
  if (open) tellPlace(open);
  else placed = "";
  if (open || follows || changed) watch();
}

/**
 * A page with a script of its own may draw its text a while after it has loaded: for so long the words of a passage
 * may still come. A page that the site draws, or one without a script, has all of its text by then.
 */
const LATE = 2500;
const drawsItself = !location.pathname.includes("/!artifact/") && document.scripts.length > 1;
const mayCome = (): boolean => drawsItself && performance.now() - lookedAt < LATE;

function tellPlace(id: string): void {
  const lines = placeOf(id);
  if (!lines && (!looked || mayCome())) return;
  const place: Partial<Box> & { top?: number } = lines ? { ...lines.last, top: lines.first.y } : {};
  const now = JSON.stringify([id, place]);
  if (now === placed) return;
  placed = now;
  tell({ type: "artifact:place", id, ...place });
}

/** A sheet covers so much of the lower edge: the page is that much longer, so that its end comes out above the sheet. */
function cover(height: number): void {
  const root = document.documentElement;
  root.classList.toggle("artifact-below", height > 0);
  if (height > 0) root.style.setProperty("--artifact-below", `${height}px`);
  else root.style.removeProperty("--artifact-below");
}

/** The edge of the window that a card keeps away from, and its distance from the passage. */
const EDGE = 12;
const GAP = 8;

/**
 * Scrolls so that the card has its room beside the passage: under it or above it, or with a sheet in what the sheet
 * leaves of the window. A passage that has it already stays where it is, and one that is not marked yet has it as soon
 * as it is.
 */
function makeRoom(id: string): void {
  const lines = placeOf(id);
  hasRoom = !!lines;
  if (!lines || !needs) return;
  const [room, below] = needs;
  const [top, bottom] = [lines.first.y, lines.last.y + lines.last.height];
  const height = below ? innerHeight - room : innerHeight;
  const isInSight = top >= EDGE && bottom <= height - EDGE;
  const fits = below || bottom + GAP + room <= height - EDGE || top - GAP - room >= EDGE;
  if (isInSight && fits) return;
  // In the middle of what a sheet leaves; with a card, so far up that the card fits under it.
  const middle = (height - (bottom - top)) / 2;
  const goal = below ? middle : Math.min(height * 0.2, height - EDGE - room - GAP - (bottom - top));
  scrollFrom(id, top - Math.max(EDGE, goal));
}

/** What scrolls: its own text is higher than it, and it lets that move. The window is the last of them. */
const scrolls = (box: Element): boolean =>
  box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY);

/**
 * Scrolls a passage up by so much, in whatever it scrolls in: a page may scroll in a box of its own, and not as a whole.
 * What the innermost one cannot do, the next one around it does.
 */
function scrollFrom(id: string, top: number): void {
  let left = top;
  const root = document.scrollingElement;
  for (let box = marksOf(id)[0]?.parentElement; box && box !== root && box !== document.body; box = box.parentElement) {
    if (!scrolls(box)) continue;
    const can = Math.max(-box.scrollTop, Math.min(left, box.scrollHeight - box.clientHeight - box.scrollTop));
    box.scrollBy({ top: can, behavior: gliding() });
    left -= can;
  }
  if (left) scrollBy({ top: left, behavior: gliding() });
}
