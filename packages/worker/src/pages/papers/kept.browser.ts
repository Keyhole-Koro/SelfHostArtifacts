/** The papers that are open on a page. This browser keeps them for the next time. */
import { keep, kept } from "../../ui/kept.browser.ts";
import type { Stage } from "../script/stage.browser.ts";
import { readSaved, type SavedPapers, toSave } from "./saved.ts";
import type { Papers } from "./state.ts";

const keyOf = ({ about }: Stage): string => `artifact.papers:${about.page}`;

/** What was open when the reader was here the last time. */
export function keptPapers(stage: Stage): SavedPapers | undefined {
  try {
    return readSaved(JSON.parse(kept(keyOf(stage)) ?? "null"));
  } catch {
    return undefined; // It is not JSON.
  }
}

/** Gives what is to be called at every change: it keeps what is open then, when nothing has changed for a moment. */
export function keeper(stage: Stage, papers: Papers): () => void {
  const key = keyOf(stage);
  let soon: ReturnType<typeof setTimeout> | undefined;
  const keepNow = () => {
    if (soon === undefined) return;
    clearTimeout(soon);
    soon = undefined;
    const saved = toSave(papers);
    keep(key, saved.kids.length ? JSON.stringify(saved) : "");
  };
  // Whoever goes meanwhile finds it as it was.
  addEventListener("pagehide", keepNow, { signal: stage.over });
  stage.over.addEventListener("abort", keepNow);
  return () => {
    clearTimeout(soon);
    soon = setTimeout(keepNow, 400);
  };
}
