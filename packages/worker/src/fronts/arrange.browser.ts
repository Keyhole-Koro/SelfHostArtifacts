/**
 * Arranging the blocks of a front with a finger or the mouse: a block is pulled by its grip to its new place. The buttons
 * at the lower edge do the same (arranging.ts), so nothing depends on this script.
 */
import { carry } from "../ui/carry.browser.ts";
import { all, elementOf, find, onceStyled } from "../ui/dom.browser.ts";
import { bring } from "../ui/frame/sight.browser.ts";
import type { How } from "../ui/frame/turn.browser.ts";

interface Place {
  region: HTMLElement;
  /** Null: at the end. */
  before: Element | null;
}

const blocksIn = (region: HTMLElement) => all(":scope > [data-block]", region);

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

document.addEventListener("turned", (event) => {
  undo.length = 0;
  while (waiting.length && !isOnItsWay()) waiting.shift()!();
  const how: How = (event as CustomEvent).detail;
  if (how === "replace") follow();
});

document.addEventListener("unsent", () => {
  waiting.length = 0;
  while (undo.length) undo.pop()!();
});

/** The block that is chosen, wherever a button has moved it. */
function follow(): void {
  const chosen = document.querySelector<HTMLElement>(".movable.chosen");
  if (chosen && !document.querySelector(".ghost")) bring(chosen);
}
onceStyled(follow);

// --- Pulling a block ---

// This hears after the above that the screen has turned: only then does every block stand where it was dropped, among
// which one that is in the hand looks for its place.
carry<Place>({
  atOnce: true,
  taken: (pressed) => pressed.closest(".grip")?.closest<HTMLElement>("[data-block]"),
  placeAt({ x, y }, block) {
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
  },
  show(place) {
    document.querySelector(".here")?.remove();
    for (const region of all("[data-region].takes")) region.classList.remove("takes");
    if (!place) return;
    const here = document.createElement("div");
    here.className = "here";
    place.region.insertBefore(here, place.before);
    place.region.classList.add("takes");
  },
  scrollers: () => all(".pane.takes, .proj.arranging"),
  land: drop,
});
