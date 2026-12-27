/**
 * The panes beside the centre. On a wide screen they fold; on a narrower one the left pane comes and goes; on a phone all
 * that is not the centre comes up as a sheet, which can be pulled down again.
 */
import { foldedCookie } from "../cookies.ts";
import { all, elementOf, ignoreClick, remember } from "../dom.browser.ts";
import { focusOn, isLost } from "./focus.browser.ts";
import { fades } from "./lines.browser.ts";
import { endPull, followPull } from "./pulled.browser.ts";
import { reveal } from "./sight.browser.ts";
import type { How } from "./turn.browser.ts";

/** Where the panes beside the centre are sheets, and so are the projects. */
export const phone = matchMedia("(max-width: 700px)");
const wide = matchMedia("(min-width: 1000px)");
/** For whoever has asked for it nothing moves by itself. */
export const calm = matchMedia("(prefers-reduced-motion: reduce)");

const project = () => document.querySelector<HTMLElement>(".proj");
const left = () => document.querySelector<HTMLElement>(".left");

type Side = "left" | "right";
/** The reader sees this pane. */
export function isUp(side: Side): boolean {
  const pane = project()?.querySelector(`.${side}`);
  return !!pane && getComputedStyle(pane).display !== "none";
}

/**
 * On a wide screen a folded pane stays folded in its project. In a narrower window the left pane comes when it is asked
 * for, and stays as well: it stands beside the centre there. Only where it covers the centre, on a phone, it comes and
 * goes.
 */
export function fold(side: Side): void {
  const it = project();
  if (it && wide.matches) note(it, side, it.classList.toggle(`folded-${side}`));
  else if (it?.matches(".has-left") && side === "left" && !phone.matches) {
    const wasUp = isUp(side);
    if (wasUp) closeSheet();
    // What is chosen in a list, or a panel, has the room beside the centre: the pane is over it only for this look.
    if (!wasUp && it.querySelector(":scope > :is(.chosen, .panel)")) left()?.classList.add("open");
    else it.classList.toggle("stays-left", !wasUp);
    note(it, "stays", !wasUp);
  } else if (!closeSheet()) left()?.classList.add("open");
  told();
}

/** Tells the server how they have left a pane (cookies.ts), with what it knows of the others. */
function note(it: HTMLElement, what: Side | "stays", is: boolean): void {
  const name = foldedCookie(it.dataset["project"] ?? "");
  const told = document.cookie.split("; ").find((one) => one.startsWith(`${name}=`));
  const all = new Map((told?.slice(name.length + 1).split(",") ?? []).map((one) => one.split(":") as [string, string]));
  all.set(what, is ? "1" : "0");
  remember(name, [...all].map((one) => one.join(":")).join(","));
}

/** After the panes have come or gone in any way: the buttons say it, the focus is where one is, and a sheet can be pulled. */
export function told(): void {
  for (const button of all("a[data-pane]")) button.ariaExpanded = String(isUp(button.dataset["pane"] as Side));
  if (!pull) for (const sheet of all(".sheet")) sheet.style.translate = "";
  cover();
  fades();
  reveal();
}
addEventListener("resize", told);
// Safari tells of a new size first, and only then what kind of screen that is.
for (const kind of [phone, wide])
  kind.addEventListener("change", () => {
    left()?.classList.remove("open"); // What was a pane does not come up as a sheet.
    if (location.hash === "#projects") closeSheet(); // Only on a phone they are one.
    told();
  });

/** Before the screen changes: what was asked for closes with the choice in it, and otherwise stays open. */
export function keepSheet(how: How): () => void {
  const stays = how !== "push" && !!left()?.matches(".open");
  return () => {
    if (stays) left()?.classList.add("open");
  };
}

/** The address names a sheet, which the style opens (:target), and not only a place on the screen. */
export const isSheetUp = (): boolean => !!document.querySelector(".sheet:target");

/** One that was opened here closes with a step back. One that was there has none before it. */
let openedHere = false;
addEventListener("hashchange", ({ oldURL }) => {
  openedHere = !new URL(oldURL).hash && isSheetUp();
  told();
});

/** The sheet that is up came with a step of its own, from the same screen without it. */
export const isSheetAStep = (): boolean => openedHere && isSheetUp();

/** Closes what was asked for, and tells whether there was something. What was chosen has a link of its own for that. */
export function closeSheet(): boolean {
  if (left()?.matches(".open")) {
    left()!.classList.remove("open");
    told();
  } else if (openedHere) history.back();
  else if (isSheetUp()) dropSheet();
  else return false;
  return true;
}

/** Takes the sheet out of the address, which closes it without a step in the history of the browser. */
export function dropSheet(): void {
  if (!isSheetUp()) return;
  location.replace("#");
  history.replaceState(history.state, "", location.pathname + location.search);
}

/** What had the focus last outside of what has come up. */
let opener: HTMLElement | undefined;
let hadPanel = false;

/**
 * What lies behind a sheet is out of reach, for the keyboard and for who hears the screen too. A panel gets the focus also
 * where it stands beside the centre: whoever opens one wants to do something there. An issue does not, as one goes on in
 * the list with the keys. When a sheet has gone, or what stood beside the centre, the focus goes back to where it was.
 */
function cover(): void {
  const up = all(".sheet:is(:target, .open, .chosen, .panel)");
  const sheet = up.find((one) => one.matches(":target, .open")) ?? up[0];
  const focused = document.activeElement as HTMLElement;
  const covers = !!sheet && phone.matches;
  const hasPanel = !!sheet?.matches(".panel");
  const wantsFocus = covers || (hasPanel && !hadPanel);
  hadPanel = hasPanel;
  for (const part of all(".rail, .dock, .head, .pane, .panel, .foot, .mode")) part.inert = covers && part !== sheet;
  if (sheet && !sheet.contains(focused)) {
    opener = focused;
    if (wantsFocus) focusOn(sheet);
  } else if (!sheet) {
    if (isLost()) opener?.focus({ preventScroll: true });
    opener = undefined;
  }
  // A field that asks for it gets it from the browser, which may come to that only after this.
  if (isLost() && !document.querySelector("[autofocus]")) focusOn(document.querySelector("main"));
}

/** So far above a sheet, a finger that comes down on what is shaded has the sheet by its upper edge too. */
const ABOVE = 16;

/**
 * The grip of a sheet that a press has taken: the grip itself, or the shade just above it. A finger that aims at the
 * upper edge of a sheet comes down a little above it as often as on it, and the grip is no 40 px high. A press there
 * closes the sheet anyway, which is what the shade is for.
 */
function gripAt(event: PointerEvent): HTMLAnchorElement | undefined {
  const pressed = elementOf(event.target);
  const grip = pressed?.closest<HTMLAnchorElement>(".grab");
  if (grip || !pressed?.matches(".shade")) return grip ?? undefined;
  return all<HTMLAnchorElement>(".sheet > .grab").find((one) => {
    const { top } = one.parentElement!.getBoundingClientRect();
    const { left, right, width } = one.getBoundingClientRect();
    const above = top - event.clientY;
    return width > 0 && above > 0 && above <= ABOVE && event.clientX >= left && event.clientX <= right;
  });
}

/** A sheet that is pulled at its upper edge: down, and where it has two heights, up (pulled.browser.ts). */
let pull: { sheet: HTMLElement; grab: HTMLAnchorElement; finger: number; from: number; down: number } | undefined;
document.addEventListener("pointerdown", (event) => {
  const grab = gripAt(event);
  if (!grab || pull) return;
  grab.setPointerCapture(event.pointerId);
  pull = { sheet: grab.closest<HTMLElement>(".sheet")!, grab, finger: event.pointerId, from: event.clientY, down: 0 };
  followPull(pull.sheet, 0);
});
document.addEventListener("pointermove", (event) => {
  if (event.pointerId !== pull?.finger) return;
  pull.down = event.clientY - pull.from;
  followPull(pull.sheet, pull.down);
});
for (const end of ["pointerup", "pointercancel"])
  document.addEventListener(end, async (event) => {
    if ((event as PointerEvent).pointerId !== pull?.finger) return;
    const { sheet, grab, down } = pull;
    pull = undefined;
    if (Math.abs(down) >= 5) ignoreClick(); // Less is a press: a hand is never quite still.
    if (await endPull(sheet, down, end === "pointercancel")) grab.click();
  });
// With a mouse, and with a long press on an iPad, a link would be carried away instead.
document.addEventListener("dragstart", (event) => {
  if (pull) event.preventDefault();
});
