/** Lines that go on beyond their place: they fade out where they do, and what one chooses in them is in sight. */
import { all, elementOf, on } from "../dom.browser.ts";

const LINES = ".facts, .foot, .chips, .tabs, .tools";

export function fades(): void {
  for (const line of all(LINES)) {
    line.classList.toggle("goes-on", line.scrollLeft + line.clientWidth < line.scrollWidth - 2);
    line.classList.toggle("came-from", line.scrollLeft > 2);
  }
}
document.addEventListener("scroll", (event) => elementOf(event.target)?.matches(LINES) && fades(), true);
// What the keys lead to. The browser leaves it where it is as long as a part of it is in sight.
on("focusin", `:is(${LINES}) :focus-visible`, (one) => one.scrollIntoView({ block: "nearest", inline: "nearest" }));

let chosenBefore: (string | null)[] = [];

/** What was chosen comes into sight: in a line, and in the tree of a project and on a board as soon as it is chosen. */
export function reveal(): void {
  const rows = all(":is(.left, .board) .row[aria-current]");
  for (const row of rows)
    if (!chosenBefore.includes(row.getAttribute("href"))) row.scrollIntoView({ block: "nearest", inline: "nearest" });
  chosenBefore = rows.map((row) => row.getAttribute("href"));

  for (const chosen of all(".chips [aria-current], .tabs [aria-current]")) {
    const line = chosen.closest<HTMLElement>(LINES)!;
    const [from, to] = [chosen.offsetLeft - line.offsetLeft, chosen.offsetWidth];
    if (from < line.scrollLeft || from + to > line.scrollLeft + line.clientWidth)
      line.scrollLeft = from - line.clientWidth / 2 + to / 2;
  }
}
