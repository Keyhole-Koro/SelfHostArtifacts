/** The list follows what is typed and chosen above it. */
import { show } from "./parts.browser.ts";
import { toast } from "./toast.browser.ts";

let latest = 0;
let typing: number | undefined;

export async function filter(form: HTMLFormElement): Promise<void> {
  clearTimeout(typing);
  const asked = new URLSearchParams();
  for (const [name, value] of new FormData(form)) if (typeof value === "string" && value) asked.append(name, value);
  const query = String(asked);
  const url = form.getAttribute("action") + (query && `?${query}`);
  if (!document.querySelector("#live")) return location.assign(url);
  const mine = ++latest;
  try {
    const res = await fetch(url);
    const page = await res.text();
    if (mine !== latest) return; // more was typed meanwhile
    if (!res.ok || new URL(res.url).pathname !== location.pathname) return location.assign(url);
    history.replaceState(null, "", url);
    show(page);
  } catch {
    toast("The site cannot be reached.");
  }
}

/** When the person stops typing for a moment. */
export function filterSoon(form: HTMLFormElement): void {
  clearTimeout(typing);
  typing = setTimeout(() => filter(form), 250);
}
