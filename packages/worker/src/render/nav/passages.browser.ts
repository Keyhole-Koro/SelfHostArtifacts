/**
 * The passages of the page that people comment on: what is selected now, what has comments already (marks.browser.ts),
 * and where the passage is at which the screen has a card open.
 */
import { elementOf, make } from "../../ui/dom.browser.ts";
import { hear, tell } from "../frame/line.browser.ts";
import { linkAt } from "../frame/link.browser.ts";
import { type Box, DRAFT, type Quote } from "../messages.ts";
import { buttonOf, light, linesOf, MARKS, mark, partOf, placeOf, STYLE, threadsOf } from "./marks.browser.ts";

/** What the screen has told last. */
let quotes: Quote[] = [];
/** The thread at whose passage a card is open, */
let open: string | undefined;
/** the one whose passage the reader has asked to see, */
let shown: string | undefined;
/** and the part of the page that they are about to comment on. */
let draft: ReturnType<typeof partOf>;
/** What was selected when the screen heard of it last. A press outside the page may take the selection away. */
let picked: Range | undefined;

const calm = matchMedia("(prefers-reduced-motion: reduce)");
const gliding = (): ScrollBehavior => (calm.matches ? "instant" : "smooth");

function draw(): void {
  mark(quotes, draft);
  light([open, shown]);
}

export function markPassages(): void {
  document.head.append(make("style", { textContent: STYLE }));
  tellOfSelection();

  hear("artifact:highlight", (message) => {
    if (!Array.isArray(message["quotes"])) return;
    quotes = message["quotes"].filter(isQuote);
    looked = !document.querySelector("#doc[aria-busy]");
    draw();
    if (open && wanted) makeRoom(open, ...wanted);
  });
  hear("artifact:focus", ({ id }) => {
    shown = typeof id === "string" ? id : undefined;
    light([open, shown]);
    const place = shown && placeOf(shown);
    if (!place) return;
    const middle = (place.first.y + place.last.y + place.last.height) / 2;
    scrollBy({ top: middle - innerHeight / 2, behavior: gliding() });
  });
  hear("artifact:card", ({ id, room, below, keys }) => {
    const before = open;
    open = typeof id === "string" ? id : undefined;
    // Whoever has closed the card with the keyboard goes on from its passage.
    if (!open && before && keys === true) buttonOf(before)?.focus({ preventScroll: true });
    const selected = currentRange() ?? picked;
    const part = open === DRAFT ? (before === DRAFT ? draft : selected && partOf(selected, LONGEST)) : undefined;
    if (open === DRAFT && before !== DRAFT) getSelection()?.removeAllRanges();
    if (part !== draft) {
      draft = part;
      draw();
    } else light([open, shown]);
    const needed = typeof room === "number" && room > 0 ? Math.min(room, innerHeight) : 0;
    cover(below === true ? needed : 0);
    wanted = undefined;
    if (open) makeRoom(open, needed, below === true);
    watch();
  });

  // A press on a marked passage shows what is said about it. Any other one in the page puts an open card away.
  document.addEventListener(
    "click",
    (event) => {
      const pressed = elementOf(event.target)?.closest<HTMLElement>(MARKS);
      if (pressed) press(pressed, event);
      else if (open) tell({ type: "artifact:elsewhere" });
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

function press(pressed: HTMLElement, event: Event): void {
  if (!linkAt(event)) event.stopPropagation(); // one in a link opens what the link leads to as well (links.browser.ts)
  const [id] = threadsOf(pressed);
  if (id) tell({ type: "artifact:comment", id });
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

/** The longest passage that one can comment on, and what is too much to look at before every picture. */
const LONGEST = 500;
const TOO_MUCH = 10_000;
/** What the screen knows of the selection, and whether that is where it is. */
let told = "";
let follows = false;
/** The mouse is down: what is selected still grows. */
let held = false;

function tellSelection(): void {
  const range = currentRange();
  const all = String(getSelection() ?? "")
    .replace(/\s+/g, " ")
    .trim();
  const text = all.slice(0, LONGEST);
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
    document.addEventListener(type, ({ pointerType }) => {
      held = type === "pointerdown" && pointerType === "mouse";
    });
  let resting: ReturnType<typeof setTimeout> | undefined;
  document.addEventListener("selectionchange", () => {
    clearTimeout(resting);
    if (!held) resting = setTimeout(tellSelection, 300);
  });
}

// --- Where the passage of the open card is, and what is selected, while the page scrolls or changes ---

/** What the screen knows of the passage. */
let placed = "";
/** The room that the card still wants, where its passage was not marked yet when the screen told of it. */
let wanted: [room: number, below: boolean] | undefined;
/**
 * The passages have been looked for in the text of the page. One in Markdown draws its text after it has loaded
 * (doc.browser.ts), and says once more that it is ready: until the screen has answered that, no passage is missing.
 */
let looked = false;
let watching = 0;

/** Looks before every picture that the browser draws, as long as the screen has something at a place in the page. */
function watch(): void {
  if (!watching) watching = requestAnimationFrame(look);
}
function look(): void {
  watching = 0;
  if (follows && !held) tellSelection();
  if (open) tellPlace(open);
  else placed = "";
  if (open || follows) watch();
}

function tellPlace(id: string): void {
  const lines = placeOf(id);
  if (!lines && !looked) return;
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
 * leaves of the window. A passage that has it already stays where it is.
 */
function makeRoom(id: string, room: number, below: boolean): void {
  const lines = placeOf(id);
  wanted = lines ? undefined : [room, below];
  if (!lines) return;
  const [top, bottom] = [lines.first.y, lines.last.y + lines.last.height];
  const height = below ? innerHeight - room : innerHeight;
  const isInSight = top >= EDGE && bottom <= height - EDGE;
  const hasRoom = below || bottom + GAP + room <= height - EDGE || top - GAP - room >= EDGE;
  if (isInSight && hasRoom) return;
  // In the middle of what a sheet leaves; with a card, so far up that the card fits under it.
  const middle = (height - (bottom - top)) / 2;
  const goal = below ? middle : Math.min(height * 0.2, height - EDGE - room - GAP - (bottom - top));
  scrollBy({ top: top - Math.max(EDGE, goal), behavior: gliding() });
}
