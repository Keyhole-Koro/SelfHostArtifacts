/** What this browser keeps for its reader. It may not be allowed to keep anything, and then the pages work without. */

export function kept(name: string): string | null {
  try {
    return localStorage.getItem(name);
  } catch {
    return null;
  }
}

/** Keeps `value` under this name; nothing, or an empty text, forgets what was there. */
export function keep(name: string, value?: string): void {
  try {
    if (value) localStorage.setItem(name, value);
    else localStorage.removeItem(name);
  } catch {
    // Nothing can be kept here.
  }
}
