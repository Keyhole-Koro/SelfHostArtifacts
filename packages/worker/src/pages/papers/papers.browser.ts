/**
 * Papers in papers, after https://github.com/Keyhole-Koro/paper-in-paper.
 *
 * The page on its screen is the lowest paper, and the desk that it lies on is its room. A link that is clicked in a
 * paper opens another one in it; a link that is carried opens in the room where it is let go. The bar of a paper moves
 * it to another place or into another room, its button lets it float above the others, with all that is in it. On a
 * narrow desk papers lie on each other, and each covers all of it.
 *
 * What is open is known in one place, state.ts. Whatever happens comes in through drag, carry, frames, choice or the key
 * below, and changes that, mostly by a function in actions. Then all of it is drawn anew: arrange.ts says where
 * everything goes, and the desk puts it there. So nobody has to keep in mind what has changed. What a paper shows is
 * written into it by load, once.
 */
import { elementOf } from "../../ui/dom.browser.ts";
import type { Stage } from "../script/stage.browser.ts";
import { close, reopenAll, take } from "./actions.browser.ts";
import { carryFromLists } from "./carry.browser.ts";
import { layOutAsPicked } from "./choice.browser.ts";
import { Desk } from "./desk.browser.ts";
import { dragPapers } from "./drag.browser.ts";
import { hearFrames, tellFrames } from "./frames.browser.ts";
import { letGo, letGoOfClosed } from "./held.browser.ts";
import { keeper, keptPapers } from "./kept.browser.ts";
import { closeOnTheWayBack } from "./steps.browser.ts";
import { explain } from "./tip.browser.ts";

/** Opens what the links in a page lead to beside it. */
export function layPapers(stage: Stage): void {
  let desk: Desk | undefined;
  stage.when("opened", () => {
    if (!desk) {
      desk = begin(stage);
      return;
    }
    // Another version of the page lies there now, under the same papers.
    desk.papers.page.source = stage.source;
    desk.draw();
  });
}

function begin(stage: Stage): Desk {
  const desk = new Desk(stage, () => {
    letGoOfClosed();
    keepSoon();
    explain(desk);
  });
  // A button of the line under the page is gone when it has done its work. The keys that it had are for what the reader
  // was at: a paper, if that was one.
  stage.keysBeside = () => {
    const { focused } = desk.papers;
    if (focused) desk.focusOn(focused);
    return !!focused;
  };
  const keepSoon = keeper(stage, desk.papers);
  hearFrames(desk);
  dragPapers(desk);
  carryFromLists(desk);
  layOutAsPicked(desk);
  closeOnTheWayBack(desk, (paper) => take(desk, paper));

  const resized = new ResizeObserver(() => {
    if (desk.fit()) tellFrames(desk);
    // Not at once: what is said below the desk goes when it has become narrow, which gives it another height again.
    desk.drawSoon();
  });
  resized.observe(desk.area);
  stage.over.addEventListener("abort", () => {
    letGo();
    resized.disconnect();
  });

  // In a paper Escape closes that. Elsewhere it closes the one that was used last, when it had nothing else to close:
  // also after a click into the text of the page, which is the most ordinary thing that a reader does.
  const closeUsed = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
    const pressed = elementOf(event.target);
    const paper = desk.paperOf(pressed) ?? desk.papers.focused ?? desk.papers.lastUsed;
    // Where something is typed or picked, the key is meant for that.
    if (!paper || pressed?.closest("input, textarea, select, [contenteditable]")) return;
    event.preventDefault();
    close(desk, paper);
  };
  desk.area.addEventListener("keydown", closeUsed);
  addEventListener("keydown", closeUsed, { signal: stage.over });

  const last = keptPapers(stage);
  if (last) reopenAll(desk, last);

  let hadPanel = false;
  const told = () => {
    const hasPanel = !!document.querySelector(".panel");
    if (hasPanel !== hadPanel) desk.showsPage = hasPanel;
    hadPanel = hasPanel;
    desk.draw();
  };
  stage.when("told", told);
  told();
  return desk;
}
