/**
 * Where one is in a pane. A pane that shows something else begins at its top, and on the way back where one was. The
 * browser sees to that only for a page that scrolls as a whole.
 */
import { all, elementOf, onceStyled } from "../dom.browser.ts";
import { keep, kept } from "../kept.browser.ts";
import { leaveUnseen } from "./focus.browser.ts";
import type { How } from "./turn.browser.ts";

/** What can be scrolled: the panes, in the centre a board and each of its columns, and home as a whole. */
const PANES = ".pane, .board, .slips, .home";
const panes = () => all(PANES);
/** What a pane shows, in a few words. */
const subjectOf = (pane: HTMLElement): string => {
  const about = pane.closest<HTMLElement>("[data-about]")?.dataset["about"] ?? "";
  return `${about} ${pane.dataset["place"] ?? pane.ariaLabel ?? ""}`;
};

const nameNow = () => `spots:${location.pathname}${location.search}`;
const [way] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
/** From when the page went the last time, if it has come back or is loaded anew. Whoever follows a link begins at the top. */
const saved = way?.type === "navigate" ? null : kept(nameNow(), "sessionStorage");
/** How far each of the things was scrolled that the panes have shown: from the left, and from the top. */
const spots = new Map<string, [number, number]>(JSON.parse(saved ?? "[]"));
const note = () => {
  for (const pane of panes()) spots.set(subjectOf(pane), [pane.scrollLeft, pane.scrollTop]);
};
const goBack = (pane: HTMLElement) => {
  const [left, top] = spots.get(subjectOf(pane)) ?? [0, 0];
  pane.scrollTo({ left, top, behavior: "instant" });
};
addEventListener("pagehide", () => {
  note();
  keep(nameNow(), JSON.stringify([...spots]), "sessionStorage");
});
onceStyled(() => {
  if (!saved) return;
  const settle = () => {
    panes().forEach(goBack);
    leaveUnseen(PANES);
  };
  settle();
  // Safari may give the focus to a field that asks for it only after this, and scrolls to it then. Until the reader does
  // something, that is put right as well.
  const early = new AbortController();
  const options = { capture: true, signal: early.signal };
  addEventListener(
    "focusin",
    (event) => elementOf(event.target)?.matches("[autofocus]") && setTimeout(settle),
    options,
  );
  for (const sign of ["pointerdown", "keydown", "wheel"]) addEventListener(sign, () => early.abort(), options);
});

/**
 * Notes where one is before the screen changes. What it returns puts that right afterwards: a pane that shows the same
 * stays there, with `held` where it was on the screen, as it is under a finger. If nothing is, that is what stands at the
 * upper edge.
 */
export function keepSpots(how: How, held: Element | null = null): () => void {
  note();
  const before = new Map(
    panes().map((pane) => {
      // What stays at the foot of a pane does not move with the rest.
      const isHeld = held && pane.contains(held) && !held.closest(".tell");
      const fixed = isHeld ? held : how === "refresh" ? firstInSight(pane) : undefined;
      return [pane, { subject: subjectOf(pane), fixed, top: fixed && topOf(fixed) }];
    }),
  );
  return () => {
    for (const pane of panes()) {
      const { subject, fixed, top } = before.get(pane) ?? {};
      if (subject === subjectOf(pane)) {
        if (fixed && pane.contains(fixed)) pane.scrollTop += topOf(fixed) - top!;
      } else if (how !== "back" && pane.closest("main, .chosen"))
        pane.scrollTo({ left: 0, top: 0, behavior: "instant" });
      else goBack(pane);
    }
    leaveUnseen(PANES);
  };
}

const topOf = (one: Element): number => one.getBoundingClientRect().top;

/** The first line in a pane that is scrolled. At its very top, what is new comes into sight. */
function firstInSight(pane: HTMLElement): Element | undefined {
  if (pane.scrollTop < 8) return undefined;
  const top = topOf(pane);
  return all(":is(.row, [data-key])", pane).find((one) => one.closest(PANES) === pane && topOf(one) >= top);
}
