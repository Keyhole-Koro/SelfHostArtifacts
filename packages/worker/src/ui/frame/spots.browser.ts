/**
 * Where one is in a pane. A pane that shows something else begins at its top, and on the way back where one was. The
 * browser sees to that only for a page that scrolls as a whole.
 */
import { all, onceStyled } from "../dom.browser.ts";
import type { How } from "./turn.browser.ts";

const panes = () => all(".pane");
/** What a pane shows, in a word. */
const subjectOf = (pane: HTMLElement): string => pane.dataset["place"] ?? pane.ariaLabel ?? "";

/** How far each of the things was scrolled that the panes have shown. */
const spots = new Map<string, number>(history.state?.spots);
const note = () => {
  for (const pane of panes()) spots.set(subjectOf(pane), pane.scrollTop);
};
addEventListener("pagehide", () => {
  note();
  history.replaceState({ spots: [...spots] }, "");
});
onceStyled(() => {
  if (history.state?.spots) for (const pane of panes()) pane.scrollTop = spots.get(subjectOf(pane)) ?? 0;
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
