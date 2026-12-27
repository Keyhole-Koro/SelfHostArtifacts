/** What this browser keeps for its reader. It may not be allowed to keep anything, and then the pages work without. */

/** The first keeps it for good, the other one in this window until it is closed. */
type Store = "localStorage" | "sessionStorage";

export function kept(name: string, store: Store = "localStorage"): string | null {
  try {
    return window[store].getItem(name);
  } catch {
    return null;
  }
}

/** Keeps `value` under this name; nothing, or an empty text, forgets what was there. */
export function keep(name: string, value?: string | null, store: Store = "localStorage"): void {
  try {
    if (value) window[store].setItem(name, value);
    else window[store].removeItem(name);
  } catch {
    // Nothing can be kept here.
  }
}
