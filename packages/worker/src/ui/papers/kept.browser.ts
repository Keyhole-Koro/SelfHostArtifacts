/** What this browser keeps: the papers that are open in the page, and what the reader has chosen. */
import { readSaved, type SavedPapers, toSave } from "./saved.ts";
import { area, papers } from "./viewer.browser.ts";

const KEY = `artifact.papers:${area.dataset.id}`;

/** A browser that is not allowed to keep anything throws. Papers do without it then. */
export function remembered(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function remember(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {}
}
function forget(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {}
}

let soon: number | undefined;
/** Keeps what is open, as soon as nothing has changed for a moment. */
export function keepSoon(): void {
  clearTimeout(soon);
  soon = setTimeout(() => {
    const saved = toSave(papers);
    if (saved.kids.length > 0) remember(KEY, JSON.stringify(saved));
    else forget(KEY);
  }, 400);
}
/** What was open when the reader was here the last time. */
export function kept(): SavedPapers | undefined {
  try {
    return readSaved(JSON.parse(remembered(KEY) ?? "null"));
  } catch {
    return undefined; // It is not JSON.
  }
}
