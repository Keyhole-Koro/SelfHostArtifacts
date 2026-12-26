/**
 * Carrying something to another place with the mouse or a finger. The thing itself stays where it is, pale, and a picture
 * of it follows the hand, until that lets go.
 */
import { elementOf, ignoreClick } from "./dom.browser.ts";

export interface Point {
  x: number;
  y: number;
}

/** What can be carried, and where to. */
export interface Carrying<Place> {
  /** What is taken is a grip, on which a finger does nothing else: it lifts the thing without a rest. */
  atOnce?: boolean;
  /** What somebody takes who presses there. */
  taken(pressed: Element): HTMLElement | null | undefined;
  /** Where it would come to stand. Undefined: nowhere. */
  placeAt(at: Point, thing: HTMLElement): Place | undefined;
  /** Shows that place, or none. */
  show(place: Place | undefined): void;
  /** What can be scrolled: it goes on by itself while something is held at its edge, or at that of what covers a part. */
  scrollers(): Iterable<HTMLElement>;
  land(thing: HTMLElement, place: Place): void;
}

interface Held<Place> {
  thing: HTMLElement;
  /** The finger that holds it. Any other one on the screen moves nothing. */
  finger: number;
  /** Where the hand was at first, where that is on the thing, and where it is now. */
  from: Point;
  on: Point;
  at: Point;
  /** A finger that rests on it is about to lift it. One that moves before wants to scroll. */
  rest?: ReturnType<typeof setTimeout> | undefined;
  /** What follows the hand, as soon as the thing is lifted. */
  ghost?: HTMLElement;
  place?: Place | undefined;
}

/** How long a finger rests on something before it lifts it, in milliseconds. */
const REST = 350;
/** A hand is never quite still. */
const STILL = { mouse: 5, finger: 10 };
/** So near to an edge what is scrolled goes on, and so far in a millisecond. */
const EDGE = 56;
const SPEED = 0.6;

/** Lets things be carried, until `over`. */
export function carry<Place>(how: Carrying<Place>, over = new AbortController().signal): void {
  let held: Held<Place> | undefined;
  over.addEventListener("abort", letGo);
  const hears = <Type extends keyof DocumentEventMap>(
    type: Type,
    heard: (event: DocumentEventMap[Type]) => void,
    options?: AddEventListenerOptions,
  ) => document.addEventListener(type, heard, { ...options, signal: over });

  hears("pointerdown", (event) => {
    // With a key a link opens in a tab or a window of its own.
    if (held || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const pressed = elementOf(event.target);
    const thing = pressed && how.taken(pressed);
    if (!thing) return;
    const { left, top } = thing.getBoundingClientRect();
    const at = pointOf(event);
    held = { thing, finger: event.pointerId, from: at, on: { x: at.x - left, y: at.y - top }, at };
    if (event.pointerType !== "mouse" && !how.atOnce) held.rest = setTimeout(lift, REST);
  });

  hears("pointermove", (event) => {
    if (held?.finger !== event.pointerId) return;
    held.at = pointOf(event);
    if (!held.ghost) {
      const way = Math.hypot(held.at.x - held.from.x, held.at.y - held.from.y);
      if (way < (held.rest ? STILL.finger : STILL.mouse)) return;
      if (held.rest) return letGo();
      lift();
    }
    follow(held);
  });

  for (const end of ["pointerup", "pointercancel"] as const)
    hears(end, ({ pointerId }) => {
      if (held?.finger !== pointerId) return;
      const { thing, ghost, place } = held;
      letGo();
      if (!ghost) return;
      ignoreClick();
      if (place && end === "pointerup") how.land(thing, place);
    });

  // Before anything else that closes on Escape
  addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape" || !held?.ghost) return;
      event.preventDefault();
      letGo();
      addEventListener("pointerup", ignoreClick, { once: true });
    },
    { capture: true, signal: over },
  );

  // While the hand has something, the browser scrolls nothing, opens no menu, and carries no link of its own.
  hears("touchmove", (event) => held?.ghost && event.preventDefault(), { passive: false });
  hears("contextmenu", (event) => held && event.preventDefault());
  hears("dragstart", (event) => held && event.preventDefault());

  // What the screen shows can change meanwhile (ui/frame/morph.browser.ts), and without the thing there is nothing to carry.
  const turned = () => {
    if (!held?.ghost) return;
    if (!held.thing.isConnected) return letGo();
    held.thing.classList.add("lifted");
    aim(held);
  };
  document.addEventListener("turned", turned, { signal: over });

  function lift(): void {
    if (!held) return;
    held.rest = undefined;
    held.thing.setPointerCapture(held.finger); // so that the hand is heard of beyond the window, too
    held.ghost = pictureOf(held.thing);
    held.thing.classList.add("lifted");
    follow(held);
    requestAnimationFrame((now) => goOn(now, now));
  }

  function letGo(): void {
    clearTimeout(held?.rest);
    held?.ghost?.remove();
    held?.thing.classList.remove("lifted");
    held = undefined;
    how.show(undefined);
  }

  function follow(it: Held<Place>): void {
    it.ghost!.style.translate = `${it.at.x - it.on.x}px ${it.at.y - it.on.y}px`;
    aim(it);
  }

  /** Finds out where it would land, and shows that. */
  function aim(it: Held<Place>): void {
    it.place = how.placeAt(it.at, it.thing);
    how.show(it.place);
  }

  function goOn(before: number, now: number): void {
    if (!held?.ghost) return;
    const far = Math.min(now - before, 50) * SPEED;
    for (const box of how.scrollers()) {
      const { left, right, top, bottom } = box.getBoundingClientRect();
      const covered = Number.parseFloat(getComputedStyle(box).scrollPaddingBottom) || 0;
      const spot = [box.scrollLeft, box.scrollTop];
      box.scrollBy({
        left: push(held.at.x, left, right) * far,
        top: push(held.at.y, top, bottom - covered) * far,
        behavior: "instant",
      });
      if (box.scrollLeft !== spot[0] || box.scrollTop !== spot[1]) aim(held);
    }
    requestAnimationFrame((next) => goOn(now, next));
  }
}

const pointOf = ({ clientX: x, clientY: y }: PointerEvent): Point => ({ x, y });

/** Whether a hand there pushes against one of two edges: -1, 0 or 1. */
const push = (at: number, from: number, to: number): number => (at < from + EDGE ? -1 : at > to - EDGE ? 1 : 0);

/** It is no part of the screen, which changes under the hand, and so it brings along what a thing has from around it. */
function pictureOf(thing: HTMLElement): HTMLElement {
  const ghost = document.createElement("div");
  ghost.className = "ghost";
  ghost.style.width = `${thing.offsetWidth}px`;
  ghost.style.height = `${thing.offsetHeight}px`;
  const style = getComputedStyle(thing);
  for (const its of ["font", "color", "--h"]) ghost.style.setProperty(its, style.getPropertyValue(its));
  ghost.append(thing.cloneNode(true));
  document.body.append(ghost);
  return ghost;
}
