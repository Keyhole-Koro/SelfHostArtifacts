import { keep, kept } from "../../ui/kept.browser.ts";
import type { Lang } from "../../ui/lang.ts";
import type { Desk } from "./desk.browser.ts";
import { PAPER_WORDS } from "./words.ts";

const t = PAPER_WORDS[document.documentElement.lang as Lang];
const UNDERSTOOD = "artifact.paperTip";

/** What papers are is said while one is open, until the reader says that they have understood. */
export function explain(desk: Desk): void {
  const { stage, papers, isNarrow } = desk;
  const does = () => {
    keep(UNDERSTOOD, "1");
    const hadKeys = stage.strip.element.contains(document.activeElement);
    stage.strip.say("papers");
    // The button is gone. The keys that it had are for what the reader was at.
    if (hadKeys) desk.focusOn(papers.focused ?? papers.page);
  };
  // A finger carries no link out of a page: that scrolls under it.
  const words = matchMedia("(any-pointer: fine)").matches ? t.aboutPapers : t.aboutPapersByFinger;
  const isNew = !isNarrow && papers.all.length > 0 && !kept(UNDERSTOOD);
  stage.strip.say("papers", isNew ? { words, act: { says: t.understood, does } } : undefined);
}
