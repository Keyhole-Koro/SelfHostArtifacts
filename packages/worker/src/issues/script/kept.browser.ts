/** What this device keeps of the issues' pages. A private window may keep nothing, and then the pages work without. */

export function kept(name: string): string | null {
  try {
    return localStorage.getItem(`issues:${name}`);
  } catch {
    return null;
  }
}

/** Keeps `value` under this name; nothing, or an empty text, forgets what was there. */
export function keep(name: string, value?: string): void {
  try {
    if (value) localStorage.setItem(`issues:${name}`, value);
    else localStorage.removeItem(`issues:${name}`);
  } catch {
    // Nothing can be kept here.
  }
}
