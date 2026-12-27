/** Lines that go on beyond their place: they fade out where they do, and what one chooses in them is in sight. */
import { all, elementOf, on } from "../dom.browser.ts";

const LINES = ".facts, .foot, .chips, .tabs, .tools";

/** The left pane, whose places stay at its top (style/frame.css): something of it has gone under them. */
const UNDER = ".left";

export function fades(): void {
  for (const line of all(LINES)) {
    line.classList.toggle("goes-on", line.scrollLeft + line.clientWidth < line.scrollWidth - 2);
    line.classList.toggle("came-from", line.scrollLeft > 2);
  }
  for (const pane of all(UNDER)) pane.classList.toggle("went-under", pane.scrollTop > 2);
}
document.addEventListener("scroll", (event) => elementOf(event.target)?.matches(`${LINES}, ${UNDER}`) && fades(), true);
// What the keys lead to. The browser leaves it where it is as long as a part of it is in sight.
on("focusin", `:is(${LINES}) :focus-visible`, (one) => one.scrollIntoView({ block: "nearest", inline: "nearest" }));

/** What was chosen in a line comes into sight. */
export function revealInLines(): void {
  for (const chosen of all(".chips [aria-current], .tabs [aria-current]")) {
    const line = chosen.closest<HTMLElement>(LINES)!;
    const [from, to] = [chosen.offsetLeft - line.offsetLeft, chosen.offsetWidth];
    if (from < line.scrollLeft || from + to > line.scrollLeft + line.clientWidth)
      line.scrollLeft = from - line.clientWidth / 2 + to / 2;
  }
}
