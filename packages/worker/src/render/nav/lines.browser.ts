/**
 * The lines that the reader is at stay where they are when the page gets another width: a paper opens beside it or
 * closes, something comes to stand beside the page, a phone is turned. A browser keeps how far a page is scrolled as a
 * number, and with lines of another length the same number is another paragraph.
 *
 * So the page holds on to a point of its text: what was pressed last, as long as the reader has not moved on from it,
 * and else what stands at the upper edge. When the width has changed, it scrolls until that point is where it was.
 */

/** A point of the page, and where the reader has it. */
interface Held {
  element: Element;
  /** How far down the element the point is: from 0 at its upper edge to 1 at its lower one. */
  into: number;
  /** How far below the upper edge of the window. */
  at: number;
}

/** So far below the upper edge the first words are looked for, for the edge may lie between two blocks. */
const REACH = 96;
const STEP = 8;
/** So long after the width has changed, what moves the page is taken for the browser's doing and not the reader's. */
const SETTLES = 150;

const isAll = (element: Element): boolean => element === document.documentElement || element === document.body;

/** Whether an element stays where it is in the window while the page scrolls under it. */
function sticks(element: Element): boolean {
  for (let one: Element | null = element; one && !isAll(one); one = one.parentElement)
    if (/^(fixed|sticky)$/.test(getComputedStyle(one).position)) return true;
  return false;
}

/** Whether an element has something to read or to see in itself, and not only other elements. */
const hasWords = (element: Element): boolean =>
  !element.firstElementChild ||
  [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && /\S/.test(node.nodeValue ?? ""));

/** The paragraph, or whatever else stands on lines of its own, that an element is a part of. */
function blockOf(element: Element): Element {
  let block = element;
  while (block.parentElement && !isAll(block.parentElement) && getComputedStyle(block).display.startsWith("inline"))
    block = block.parentElement;
  return block;
}

/** Holds an element at a height of the window. */
function hold(element: Element, at: number): Held {
  const { top, height } = element.getBoundingClientRect();
  return { element, at, into: height > 0 ? Math.min(1, Math.max(0, (at - top) / height)) : 0 };
}

/** What stands at the upper edge of the window, or of the box in which the page scrolls. */
function atTheEdge(box: Element | null): Held | undefined {
  if ((box ? box.scrollTop : window.scrollY) < 1) return undefined; // The beginning stays the beginning.
  const { top, left, width } = box?.getBoundingClientRect() ?? { top: 0, left: 0, width: innerWidth };
  let around: Element | undefined;
  for (let y = top + 1; y <= top + REACH; y += STEP)
    for (const share of [0.5, 0.25, 0.75]) {
      const found = document.elementFromPoint(left + width * share, y);
      if (!found || isAll(found) || found === box || (box && !box.contains(found)) || sticks(found)) continue;
      if (hasWords(found)) return hold(blockOf(found), y);
      around ??= found;
    }
  return around && hold(around, top + 1);
}

/** How far the point that is held is from where the reader had it. Nothing, if it is not in the page any more. */
function offBy({ element, into, at }: Held): number | undefined {
  if (!element.isConnected || element.getClientRects().length === 0) return undefined;
  const { top, height } = element.getBoundingClientRect();
  return top + into * height - at;
}

/** What scrolls the element: a box of the page, or the window. */
export function scrollerOf(element: Element): Element | Window {
  for (let box = element.parentElement; box && !isAll(box); box = box.parentElement)
    if (box.scrollHeight > box.clientHeight + 1 && /^(auto|scroll)$/.test(getComputedStyle(box).overflowY)) return box;
  return window;
}

function bringBack(held: Held): void {
  const by = offBy(held);
  if (by === undefined || Math.abs(by) < 1) return;
  const scroller = scrollerOf(held.element);
  const from = scroller instanceof Element ? scroller.scrollTop : scroller.scrollY;
  // Safari has only whole pixels here and cuts off the rest, which would be a pixel too few.
  scroller.scrollTo({ top: Math.round(from + by), behavior: "instant" });
}

/** `turned` hears when the width has changed, before the lines are brought back. */
export function keepLines(turned: () => void): void {
  let width = innerWidth;
  let held: Held | undefined;
  let settling: ReturnType<typeof setTimeout> | undefined;
  const settled = () => {
    clearTimeout(settling);
    settling = undefined;
  };

  /** Says whether the page has another width than before. Then the reader has what they held where they held it. */
  const settle = (): boolean => {
    if (innerWidth === width) return false;
    width = innerWidth;
    turned();
    if (held) bringBack(held);
    settled();
    settling = setTimeout(settled, SETTLES);
    return true;
  };
  addEventListener("resize", settle);
  addEventListener(
    "scroll",
    ({ target }) => {
      if (settle()) return;
      const by = held && offBy(held);
      if (by !== undefined && Math.abs(by) < 1.5) return; // It is where it was: we have scrolled, or something else has.
      // A browser may put the page somewhere else itself when its lines have changed, a moment after us.
      if (held && settling) bringBack(held);
      else held = atTheEdge(target instanceof Element ? target : null);
    },
    { capture: true, passive: true },
  );
  // Whoever scrolls means it, whenever that is.
  for (const sign of ["wheel", "touchmove", "keydown", "pointerdown"])
    addEventListener(sign, settled, { capture: true, passive: true });

  // The eyes are at what was pressed: a link that opens a paper stays under the pointer.
  document.addEventListener(
    "click",
    ({ target, clientY }) => {
      if (!(target instanceof Element) || isAll(target) || !hasWords(target) || sticks(target)) return;
      const { top, bottom } = target.getBoundingClientRect();
      held = hold(target, clientY > top && clientY < bottom ? clientY : top);
    },
    true,
  );
}
