/**
 * Whoever comes to a page from the search is led to the words that they looked for (render/nav/found.browser.ts). The
 * server says them at the page's place, once: the address of the screen does not keep them, so on the way back, and
 * after a reload, the reader is where they were, and nothing is marked.
 */
import type { Stage } from "./stage.browser.ts";

export function leadToFound(stage: Stage): void {
  const words = (stage.box.dataset["find"] ?? "").split(/\s+/).filter(Boolean);
  delete stage.box.dataset["find"];
  // Somebody who was in the page already has their place in it.
  if (words.length === 0 || stage.spot !== undefined) return;
  let opened = 0;
  stage.when("opened", () => opened++);
  // A page in Markdown is ready twice: the second time its text is there.
  stage.when("ready", () => {
    if (opened === 1) stage.tell({ type: "artifact:find", words });
  });
}
