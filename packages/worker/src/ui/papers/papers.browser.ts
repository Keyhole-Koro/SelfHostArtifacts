/**
 * Papers in papers (/assets/paper.js), after https://github.com/Keyhole-Koro/paper-in-paper.
 *
 * The page in the viewer is the lowest paper, and the frame's area is its room. A link that is clicked in a paper opens
 * another one in it; a link that is carried opens in the room where it is let go. The bar of a paper moves it to another
 * place or into another room, its button lets it float above the others, with all that is in it. On a narrow screen
 * papers lie on each other, one to a screen.
 *
 * What is open is known in one place, state.ts. Whatever happens comes in through drag, carry, frames, choice or the
 * keys below, and changes that, mostly by a function in actions. Then all of it is drawn anew: arrange.ts says where
 * everything goes, and draw puts it there. So nobody has to keep in mind what has changed. What a paper shows is written
 * into it by load, once.
 */
import "./carry.browser.ts";
import "./choice.browser.ts";
import "./drag.browser.ts";
import { elementOf } from "../dom.browser.ts";
import { close, reopenAll } from "./actions.browser.ts";
import { draw, drawSoon } from "./draw.browser.ts";
import { tellFrames } from "./frames.browser.ts";
import { letGo } from "./held.browser.ts";
import { keptPapers } from "./kept.browser.ts";
import { area, narrow, papers } from "./viewer.browser.ts";

new ResizeObserver(drawSoon).observe(area);
narrow.addEventListener("change", () => {
  draw();
  tellFrames();
});

// Escape closes an open menu first, and a paper only when it is pressed again. ui.js, which closes the menu, hears of the
// key before the second listener here does.
let menuIsOpen = false;
document.addEventListener(
  "keydown",
  () => {
    menuIsOpen = document.querySelector("details[data-menu][open]") !== null;
  },
  true,
);
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || e.defaultPrevented || letGo() || menuIsOpen) return;
  // Where something is typed or picked, the key is meant for that.
  if (elementOf(e.target)?.closest("input, textarea, select, [contenteditable], details[open]")) return;
  if (papers.focused) close(papers.focused);
});

tellFrames();
const last = keptPapers();
if (last) reopenAll(last);
draw();
