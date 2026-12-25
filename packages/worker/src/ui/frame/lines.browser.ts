/** Lines that go on beyond their place: they fade out where they do, and what one chooses in them is in sight. */
import { all, elementOf, on } from "../dom.browser.ts";

const LINES = ".facts, .foot, .chips, .tabs";

export function fades(): void {
  for (const line of all(LINES)) {
    line.classList.toggle("goes-on", line.scrollLeft + line.clientWidth < line.scrollWidth - 2);
    line.classList.toggle("came-from", line.scrollLeft > 2);
  }
}
document.addEventListener("scroll", (event) => elementOf(event.target)?.matches(LINES) && fades(), true);
// What the keys lead to. The browser leaves it where it is as long as a part of it is in sight.
on("focusin", `:is(${LINES}) :focus-visible`, (one) => one.scrollIntoView({ block: "nearest", inline: "nearest" }));

const CHOSEN = ":is(.rail .all, .left, .board) a[aria-current]";
let chosenBefore: (string | null)[] = [];

/** What was chosen comes into sight in the rail, in the left pane and on a board: as soon as it is, or as they come up. */
export function reveal(): void {
  const chosen = all(CHOSEN).filter((one) => one.getClientRects().length);
  for (const one of chosen) if (!chosenBefore.includes(one.getAttribute("href"))) bring(one);
  chosenBefore = chosen.map((one) => one.getAttribute("href"));
}

/** What was out of sight comes to the middle, with what stands around it. */
function bring(one: HTMLElement): void {
  const { top } = one.getBoundingClientRect();
  one.scrollIntoView({ block: "nearest", inline: "nearest" });
  if (Math.abs(one.getBoundingClientRect().top - top) > one.offsetHeight) one.scrollIntoView({ block: "center" });
}

/** The same in a line. */
export function revealInLines(): void {
  for (const chosen of all(".chips [aria-current], .tabs [aria-current]")) {
    const line = chosen.closest<HTMLElement>(LINES)!;
    const [from, to] = [chosen.offsetLeft - line.offsetLeft, chosen.offsetWidth];
    if (from < line.scrollLeft || from + to > line.scrollLeft + line.clientWidth)
      line.scrollLeft = from - line.clientWidth / 2 + to / 2;
  }
}
