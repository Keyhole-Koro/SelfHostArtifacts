/**
 * Arranging the blocks of a front with a finger or the mouse: a block is pulled by its grip to its new place. The buttons
 * at the lower edge do the same (arranging.ts), so nothing depends on this script.
 */
import { all, elementOf, find } from "../ui/dom.browser.ts";

interface Held {
  block: HTMLElement;
  /** Where it was taken, and where the finger is on it. */
  from: { x: number; y: number };
  on: { x: number; y: number };
  /** What follows the finger, as soon as it has moved. */
  ghost?: HTMLElement;
  place?: Place | undefined;
}
interface Place {
  region: HTMLElement;
  /** Null: at the end. */
  before: Element | null;
}

let held: Held | undefined;
/** The click that comes after a block was dropped chooses nothing. */
let dropped = false;

document.addEventListener("pointerdown", (event) => {
  const grip = elementOf(event.target)?.closest(".grip");
  const block = grip?.closest<HTMLElement>("[data-block]");
  if (!grip || !block || event.button) return;
  const { left, top } = block.getBoundingClientRect();
  const [x, y] = [event.clientX, event.clientY];
  held = { block, from: { x, y }, on: { x: x - left, y: y - top } };
  grip.setPointerCapture(event.pointerId);
});

document.addEventListener("pointermove", ({ clientX: x, clientY: y }) => {
  if (!held) return;
  if (!held.ghost) {
    if (Math.hypot(x - held.from.x, y - held.from.y) < 5) return;
    held.ghost = lift(held.block);
    requestAnimationFrame(goOn);
  }
  held.ghost.style.translate = `${x - held.on.x}px ${y - held.on.y}px`;
  held.place = placeAt(x, y, held.block);
  show(held.place);
  near = { x, y };
});

for (const end of ["pointerup", "pointercancel"])
  document.addEventListener(end, () => {
    if (!held) return;
    const { block, ghost, place } = held;
    held = undefined;
    if (!ghost) return;
    ghost.remove();
    block.classList.remove("lifted");
    show(undefined);
    dropped = true;
    setTimeout(() => {
      dropped = false;
    });
    if (place && end === "pointerup") drop(block, place);
  });

addEventListener(
  "click",
  (event) => {
    if (!dropped) return;
    event.preventDefault();
    event.stopPropagation();
  },
  true,
);

/** A picture of the block for the finger; the block itself stays where it is, pale, until it is dropped. */
function lift(block: HTMLElement): HTMLElement {
  const ghost = document.createElement("div");
  ghost.className = "ghost";
  ghost.style.width = `${block.offsetWidth}px`;
  ghost.style.height = `${block.offsetHeight}px`;
  ghost.append(block.cloneNode(true));
  // Inside of the project, whose colour it has.
  find(".proj").append(ghost);
  block.classList.add("lifted");
  return ghost;
}

function placeAt(x: number, y: number, block: HTMLElement): Place | undefined {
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

/** The block stands at its new place at once. The form that says so to the server brings the same. */
function drop(block: HTMLElement, { region, before }: Place): void {
  const was = [block.parentElement, block.nextElementSibling];
  region.insertBefore(block, before);
  if (was[0] === region && was[1] === block.nextElementSibling) return;
  const order = blocksIn(region);
  const form = find<HTMLFormElement>("#drop form");
  const says = { block: block.dataset["block"], to: region.dataset["region"], after: order[order.indexOf(block) - 1] };
  for (const [name, value] of Object.entries(says))
    find<HTMLInputElement>(`[name="${name}"]`, form).value =
      value instanceof HTMLElement ? value.dataset["block"]! : (value ?? "");
  form.requestSubmit();
}

let near = { x: 0, y: 0 };
/** While a block is held at the upper or the lower edge of what scrolls, that goes on by itself. */
function goOn(): void {
  if (!held?.ghost) return;
  const under = held.place?.region.closest<HTMLElement>(".pane");
  for (const box of [under, document.querySelector<HTMLElement>(".arranging")]) {
    if (!box || box.scrollHeight <= box.clientHeight) continue;
    const { top, bottom } = box.getBoundingClientRect();
    if (near.y < top + 56) box.scrollTop -= 9;
    else if (near.y > bottom - 56) box.scrollTop += 9;
  }
  requestAnimationFrame(goOn);
}
