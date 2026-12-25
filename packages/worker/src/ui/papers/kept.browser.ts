/** The papers that are open in the page. This browser keeps them for the next time. */
import { keep, kept } from "../kept.browser.ts";
import { readSaved, type SavedPapers, toSave } from "./saved.ts";
import { area, papers } from "./viewer.browser.ts";

const KEY = `artifact.papers:${area.dataset.id}`;

let soon: number | undefined;
/** Keeps what is open, as soon as nothing has changed for a moment. */
export function keepSoon(): void {
  clearTimeout(soon);
  soon = setTimeout(() => {
    const saved = toSave(papers);
    keep(KEY, saved.kids.length ? JSON.stringify(saved) : "");
  }, 400);
}
/** What was open when the reader was here the last time. */
export function keptPapers(): SavedPapers | undefined {
  try {
    return readSaved(JSON.parse(kept(KEY) ?? "null"));
  } catch {
    return undefined; // It is not JSON.
  }
}
