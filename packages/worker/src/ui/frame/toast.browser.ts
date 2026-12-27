/** The line at the lower edge: what was just done, or what did not work. */
import { all, make } from "../dom.browser.ts";

let going: ReturnType<typeof setTimeout> | undefined;

const lineNow = () => document.querySelector<HTMLElement>(".toast");

/** It stands above a bar that it would cover, and above the field in which one writes, unless that leaves no room there. */
function clear(): void {
  const line = lineNow();
  if (!line) return;
  line.style.bottom = "";
  const place = line.getBoundingClientRect();
  const covered = all(".mode, .dock, .tell, :is(.write, .writer):focus-within")
    .map((bar) => bar.getBoundingClientRect())
    .filter((bar) => bar.left < place.right && bar.right > place.left)
    .filter((bar) => bar.top < place.bottom && bar.bottom > place.top)
    .filter((bar) => bar.top > place.height + 24);
  if (covered.length) line.style.bottom = `${innerHeight - Math.min(...covered.map(({ top }) => top)) + 12}px`;
}
// As soon as the field is in sight. Whoever leaves it to press the line finds that where it was.
document.addEventListener("focusin", ({ target }) => {
  if ((target as Element).closest(".write, .writer")) requestAnimationFrame(clear);
});

/**
 * It goes by itself, unless something in it has the focus or is open, or the pointer rests on it: whoever goes for its
 * button finds it there. It goes a moment after they have left it.
 */
export function toast(): void {
  clearTimeout(going);
  const line = lineNow();
  if (!line) return;
  clear();
  if (line.hasAttribute("data-stays")) return; // Whoever has said it takes it away (waiting.browser.ts).
  // Under a finger nothing rests: there the line would count as pointed at until the next tap somewhere else.
  const isPointedAt = () => matchMedia("(hover: hover)").matches && line.matches(":hover");
  const isHeld = () => line.contains(document.activeElement) || !!line.querySelector("[open]") || isPointedAt();
  const wait = (time: number) => {
    going = setTimeout(() => (isHeld() ? wait(1500) : line.remove()), time);
  };
  wait(line.querySelector("button, a") ? 8000 : 4000);
}

/** On a line that was said while another screen was on its way: nobody has read it when that one comes. */
const UNREAD = "data-unread";
// No screen is on its way any more (turn.browser.ts): the line is read where it stands.
document.addEventListener("rested", () => lineNow()?.removeAttribute(UNREAD));

/** Says something that no screen says. `act` is what can be done about it. */
export function say(text: string, act?: HTMLElement): void {
  document.querySelector(".toast")?.remove();
  const words = make("span", { className: "w" }, text.trim().slice(0, 300));
  const line = make("div", { className: "toast", role: "status" }, make("p", {}, words));
  if (act) line.append(act);
  line.toggleAttribute(UNREAD, document.documentElement.classList.contains("turning"));
  document.querySelector(".app")?.append(line);
  document.dispatchEvent(new Event("said"));
  toast();
}

/**
 * The line is no part of a screen, and has its time whatever becomes of the screen under it. Takes it out before the
 * screen changes, and gives what puts it back: when the screen is only drawn anew, for which nobody has asked (`always`),
 * and when the line was said while the screen that comes was on its way. A screen that has a line of its own says that.
 */
export function keepLine(always: boolean): () => void {
  const line = lineNow();
  if (!line || !(always || line.hasAttribute(UNREAD))) return () => {};
  const focused = line.contains(document.activeElement) ? (document.activeElement as HTMLElement) : undefined;
  line.remove();
  line.removeAttribute(UNREAD);
  return () => {
    if (lineNow()) return;
    document.querySelector(".app")?.append(line);
    focused?.focus({ preventScroll: true });
  };
}
