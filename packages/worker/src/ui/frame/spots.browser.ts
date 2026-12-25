/**
 * Where one is in a pane. A pane that shows something else begins at its top, and on the way back where one was. The
 * browser sees to that only for a page that scrolls as a whole.
 */
import { all, onceStyled } from "../dom.browser.ts";
import { keep, kept } from "../kept.browser.ts";
import type { How } from "./turn.browser.ts";

const panes = () => all(".pane");
/** What a pane shows, in a word. */
const subjectOf = (pane: HTMLElement): string => pane.dataset["place"] ?? pane.ariaLabel ?? "";

const nameNow = () => `spots:${location.pathname}${location.search}`;
const [way] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
/** From when the page went the last time, if it has come back or is loaded anew. Whoever follows a link begins at the top. */
const saved = way?.type === "navigate" ? null : kept(nameNow(), "sessionStorage");
/** How far each of the things was scrolled that the panes have shown. */
const spots = new Map<string, number>(JSON.parse(saved ?? "[]"));
const note = () => {
  for (const pane of panes()) spots.set(subjectOf(pane), pane.scrollTop);
};
addEventListener("pagehide", () => {
  note();
  keep(nameNow(), JSON.stringify([...spots]), "sessionStorage");
});
onceStyled(() => {
  if (saved) for (const pane of panes()) pane.scrollTop = spots.get(subjectOf(pane)) ?? 0;
});

/**
 * Notes where one is before the screen changes. What it returns puts that right afterwards: a pane that shows the same
 * stays there, with `held` where it was on the screen, as it is under a finger.
 */
export function keepSpots(how: How, held: Element | null = null): () => void {
  note();
  const before = new Map(panes().map((pane) => [pane, subjectOf(pane)]));
  const top = held?.getBoundingClientRect().top;
  return () => {
    for (const pane of panes()) {
      const subject = subjectOf(pane);
      if (before.get(pane) === subject) {
        if (held && pane.contains(held)) pane.scrollTop += held.getBoundingClientRect().top - top!;
      } else {
        const wasChosen = how !== "back" && pane.matches(".centre, .chosen");
        pane.scrollTop = wasChosen ? 0 : (spots.get(subject) ?? 0);
      }
    }
  };
}
