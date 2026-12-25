/**
 * Arranging the blocks of a front with a finger or the mouse: a block is pulled by its grip to its new place. The buttons
 * at the lower edge do the same (arranging.ts), so nothing depends on this script.
 */
import { all, elementOf, find, ignoreClick } from "../ui/dom.browser.ts";

interface Point {
  x: number;
  y: number;
}
interface Held {
  block: HTMLElement;
  /** The finger that holds it. Any other one on the screen moves nothing. */
  finger: number;
  /** Where the finger was at first, where it is on the block, and where it is now. */
  from: Point;
  on: Point;
  at: Point;
  /** What follows the finger, as soon as that has moved. */
  ghost?: HTMLElement;
  place?: Place | undefined;
}
interface Place {
  region: HTMLElement;
  /** Null: at the end. */
  before: Element | null;
}

let held: Held | undefined;

document.addEventListener("pointerdown", (event) => {
  const grip = elementOf(event.target)?.closest(".grip");
  const block = grip?.closest<HTMLElement>("[data-block]");
  if (!grip || !block || event.button || held) return;
  const { left, top } = block.getBoundingClientRect();
  const at = { x: event.clientX, y: event.clientY };
  held = { block, finger: event.pointerId, from: at, on: { x: at.x - left, y: at.y - top }, at };
  grip.setPointerCapture(event.pointerId);
});

document.addEventListener("pointermove", ({ clientX: x, clientY: y, pointerId }) => {
  if (held?.finger !== pointerId) return;
  held.at = { x, y };
  if (!held.ghost) {
    if (Math.hypot(x - held.from.x, y - held.from.y) < 5) return;
    held.ghost = pictureOf(held.block);
    lift(held);
    requestAnimationFrame(goOn);
  }
  held.ghost.style.translate = `${x - held.on.x}px ${y - held.on.y}px`;
  aim(held);
});

for (const end of ["pointerup", "pointercancel"] as const)
  document.addEventListener(end, ({ pointerId }) => {
    if (held?.finger !== pointerId) return;
    const { block, ghost, place } = held;
    letGo();
    if (!ghost) return;
    ignoreClick();
    if (place && end === "pointerup") drop(block, place);
  });

// Before anything else that closes on Escape
addEventListener(
  "keydown",
  (event) => {
    if (event.key !== "Escape" || !held) return;
    event.preventDefault();
    letGo();
    addEventListener("pointerup", ignoreClick, { once: true });
  },
  true,
);

/** The block stays where it is. */
function letGo(): void {
  held?.ghost?.remove();
  held?.block.classList.remove("lifted");
  held = undefined;
  show(undefined);
}

function pictureOf(block: HTMLElement): HTMLElement {
  const ghost = document.createElement("div");
  ghost.className = "ghost";
  ghost.style.width = `${block.offsetWidth}px`;
  ghost.style.height = `${block.offsetHeight}px`;
  ghost.append(block.cloneNode(true));
  return ghost;
}

/** The finger has a picture of the block; the block itself stays where it is, pale, until it is dropped. */
function lift({ block, ghost }: Held): void {
  // Inside of the project, whose colour it has.
  find(".proj").append(ghost!);
  block.classList.add("lifted");
}

/** Finds out where the block would land, and shows it. */
function aim(it: Held): void {
  it.place = placeAt(it.at, it.block);
  show(it.place);
}

function placeAt({ x, y }: Point, block: HTMLElement): Place | undefined {
  const region = document.elementsFromPoint(x, y).find((one) => one.matches("[data-region]")) as
    | HTMLElement
    | undefined;
  const { region: name = "" } = region?.dataset ?? {};
  if (!region || !block.dataset["room"]!.split(" ").includes(name)) return undefined;
  const line = name === "header" || name === "footer";
  const before = blocksIn(region).find((one) => {
    const { left, top, width, height } = one.getBoundingClientRect();
    return one !== block && (line ? x < left + width / 2 : y < top + height / 2);
  });
  return { region, before: before ?? null };
}

const blocksIn = (region: HTMLElement) => all(":scope > [data-block]", region);

function show(place: Place | undefined): void {
  document.querySelector(".here")?.remove();
  for (const region of all("[data-region].takes")) region.classList.remove("takes");
  if (!place) return;
  const here = document.createElement("div");
  here.className = "here";
  place.region.insertBefore(here, place.before);
  place.region.classList.add("takes");
}

/** While a block is held at the upper or the lower edge of what scrolls, that goes on by itself. */
function goOn(): void {
  if (!held?.ghost) return;
  const under = held.place?.region.closest<HTMLElement>(".pane");
  const bar = find(".mode").getBoundingClientRect().top;
  for (const box of [under, document.querySelector<HTMLElement>(".arranging")]) {
    if (!box || box.scrollHeight <= box.clientHeight) continue;
    const { top, bottom } = box.getBoundingClientRect();
    const before = box.scrollTop;
    if (held.at.y < top + 56) box.scrollTop -= 9;
    else if (held.at.y > Math.min(bottom, bar) - 56) box.scrollTop += 9;
    if (box.scrollTop !== before) aim(held);
  }
  requestAnimationFrame(goOn);
}

// --- Telling the server ---

/** A move begins where the one before has led. So what comes while that is on its way waits for its answer. */
const waiting: (() => void)[] = [];
const isOnItsWay = () => !!document.querySelector(".arranging > .mode [aria-busy=true]");

/** What puts blocks back that stand at their new place already, before the server has said yes to it. */
const undo: (() => void)[] = [];

/** The block stands at its new place at once. The form that says so to the server brings the same. */
function drop(block: HTMLElement, place: Place): void {
  const { region, before } = place;
  if (before && before.parentElement !== region) return; // An answer has moved that one meanwhile.
  const [from, next] = [block.parentElement!, block.nextElementSibling];
  region.insertBefore(block, before);
  if (from === region && next === block.nextElementSibling) return;
  undo.push(() => from.insertBefore(block, next));
  if (isOnItsWay()) {
    waiting.push(() => drop(block, place));
    return;
  }
  const form = document.querySelector<HTMLFormElement>("#drop form");
  if (!form) return; // Arranging has come to an end meanwhile.
  const order = blocksIn(region);
  const after = order[order.indexOf(block) - 1];
  const says = { block: block.dataset["block"], to: region.dataset["region"], after: after?.dataset["block"] };
  for (const [name, value] of Object.entries(says))
    find<HTMLInputElement>(`[name="${name}"]`, form).value = value ?? "";
  form.requestSubmit();
}

/** What one presses in the bar waits as well: a button moves a block too, and "Done" would leave the moves behind. */
function wait(event: Event, pressed: HTMLElement | null | undefined): void {
  if (!pressed?.closest(".arranging > .mode") || !isOnItsWay()) return;
  event.preventDefault();
  waiting.push(() => pressed.click());
}
document.addEventListener("submit", (event) => wait(event, event.submitter), true);
document.addEventListener("click", (event) => wait(event, elementOf(event.target)?.closest("a")), true);

document.addEventListener("turned", () => {
  undo.length = 0;
  while (waiting.length && !isOnItsWay()) waiting.shift()!();
  // The next block may be in the hand by the time that the answer about the last one comes.
  if (!held?.ghost) return;
  if (!held.block.isConnected) return letGo();
  lift(held);
  aim(held);
});

document.addEventListener("unsent", () => {
  waiting.length = 0;
  while (undo.length) undo.pop()!();
});
