/** Lines that go on beyond their place: they fade out where they do, and what is chosen in them is in sight. */
import { all, elementOf } from "../dom.browser.ts";

const LINES = ".facts, .foot, .chips, .tabs";

export function fades(): void {
  for (const line of all(LINES)) {
    line.classList.toggle("goes-on", line.scrollLeft + line.clientWidth < line.scrollWidth - 2);
    line.classList.toggle("came-from", line.scrollLeft > 2);
  }
}
document.addEventListener("scroll", (event) => elementOf(event.target)?.matches(LINES) && fades(), true);

export function reveal(): void {
  for (const chosen of all(".chips [aria-current], .tabs [aria-current]")) {
    const line = chosen.closest<HTMLElement>(LINES)!;
    const [from, to] = [chosen.offsetLeft - line.offsetLeft, chosen.offsetWidth];
    if (from < line.scrollLeft || from + to > line.scrollLeft + line.clientWidth)
      line.scrollLeft = from - line.clientWidth / 2 + to / 2;
  }
}
