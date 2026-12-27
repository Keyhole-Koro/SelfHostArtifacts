/**
 * On a narrow desk a paper covers what it was opened from, as if one had gone to another page. So it is a step in the
 * history of the browser there, and the way back closes it.
 */
import { stepHere } from "../../ui/go.browser.ts";
import type { Desk } from "./desk.browser.ts";
import type { Paper } from "./state.ts";

/** What such a step has with it, beside what script/place.browser.ts keeps there. */
interface Step {
  /** How many papers are open at it. */
  papers?: number;
  /** One of them was opened with it, and not before. */
  isOpening?: boolean;
}
const step = (): Step => (history.state as Step | null) ?? {};

/** The reader has opened one more. */
export function stepOnto({ papers, isNarrow }: Desk): void {
  if (!isNarrow) return;
  const open = papers.all.length;
  history.replaceState({ ...step(), papers: open - 1 } satisfies Step, "");
  stepHere({ papers: open, isOpening: true } satisfies Step);
}

/** On its way back, which takes a moment: a second press would lead out of the page. */
const goingBack = new WeakSet<Desk>();

/** Closes the paper by going back, where the last step was to open it. */
export function stepsBackFrom(desk: Desk, paper: Paper): boolean {
  if (goingBack.has(desk)) return true;
  const { papers } = desk;
  const isLast = paper === papers.lastUsed && !paper.children.length && step().papers === papers.all.length;
  if (!isLast || !step().isOpening) return false;
  goingBack.add(desk);
  history.back();
  return true;
}

/** Closes the uppermost papers when the reader has gone back to where they were not open yet. */
export function closeOnTheWayBack(desk: Desk, close: (paper: Paper) => void): void {
  const { papers, stage } = desk;
  const cameBack = () => {
    goingBack.delete(desk);
    const open = step().papers;
    if (open === undefined || location.pathname !== stage.path) return;
    while (papers.all.length > open) close(papers.lastUsed!);
  };
  addEventListener("popstate", cameBack, { signal: stage.over });
}
