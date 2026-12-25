/** What papers are, in two sentences. They show whenever a paper opens, until the reader says that they have understood. */
import { find } from "../dom.browser.ts";
import { keep, kept } from "../kept.browser.ts";

const KEY = "artifact.paperTip";
const tip = find("#paper-tip");

export function showTip(): void {
  if (!kept(KEY)) tip.hidden = false;
}
find(".paper-tip-ok", tip).addEventListener("click", () => {
  tip.hidden = true;
  keep(KEY, "1");
});
