/**
 * The page has parts (data-part). When the site sends the page again, those that changed take the place of the old ones,
 * and a part that somebody is writing in is left alone until they are done.
 */
import { all } from "../../ui/dom.browser.ts";
import type { Field } from "./fields.browser.ts";
import { openAsBefore } from "./folds.browser.ts";

/** A part as the site wrote it: without what the reader's clicks and our scripts have changed since. */
function bare(part: HTMLElement): string {
  // Not importNode(), which would load the pictures of a page that is only compared.
  const copy = part.cloneNode(true) as HTMLElement;
  for (const time of all("time", copy)) {
    time.textContent = "";
    time.removeAttribute("title");
  }
  for (const list of all("datalist", copy)) list.textContent = "";
  for (const element of [copy, ...all("[open], [hidden], .busy", copy)]) {
    element.removeAttribute("open");
    element.removeAttribute("hidden");
    element.classList.remove("busy");
    if (!element.className) element.removeAttribute("class");
  }
  return copy.outerHTML;
}

/** Whether somebody is writing in a part, or has something in it that is kept nowhere else. */
function inUse(part: HTMLElement): boolean {
  const focused = document.activeElement;
  const writing = focused?.matches("textarea, select, input:not([type=checkbox], [type=radio])");
  if (writing && part.contains(focused)) return true;
  // What somebody else has written meanwhile (send.browser.ts) stays until the person has done something about it.
  return part.querySelector(".clash") !== null || all<Field>("textarea, input", part).some(holdsMore);
}

function holdsMore(field: Field): boolean {
  if (field.dataset["uploading"]) return true;
  // Drafts are kept on the device, and a box in a text is sent as soon as it is ticked.
  if (field.dataset["draft"] || field.dataset["box"] || field.type === "hidden" || field.type === "file") return false;
  return field instanceof HTMLInputElement && (field.type === "checkbox" || field.type === "radio")
    ? field.checked !== field.defaultChecked
    : field.value !== field.defaultValue;
}

function put(old: HTMLElement, next: HTMLElement): void {
  if (bare(old) === bare(next)) {
    // Only "5 minutes ago" may have become "6 minutes ago".
    const times = all("time", next);
    for (const [i, time] of all("time", old).entries()) time.textContent = times[i]!.textContent;
    return;
  }
  const part = document.importNode(next, true);
  openAsBefore(part, old);
  old.replaceWith(part);
  part.dispatchEvent(new Event("parts", { bubbles: true }));
}

/** `sent` is where a change came from: its part is replaced even if the person is still in it. */
function replaceParts(page: Document, sent?: Element): void {
  const mine = sent?.closest("[data-part]") ?? null;
  const isInner = (part: HTMLElement) => Boolean(part.parentElement?.closest("[data-part]"));
  const replace = (old: HTMLElement) => {
    const next = page.querySelector<HTMLElement>(`[data-part="${CSS.escape(old.dataset["part"]!)}"]`);
    if (!next) {
      // One of several in another part that is in use, such as a question that was decided elsewhere.
      if (old === mine || (isInner(old) && !inUse(old))) old.remove();
    } else if (old.contains(mine) || !inUse(old)) put(old, next);
    else all("[data-part]", old).forEach(replace);
  };
  const outer = all("[data-part]").filter((part) => !isInner(part));
  outer.forEach(replace);
}

let shownAt = Date.now();

/** Brings the page to what the site has sent. */
export function show(html: string, sent?: Element): void {
  const page = new DOMParser().parseFromString(html, "text/html");
  const live = document.querySelector<HTMLElement>("#live");
  const version = page.querySelector<HTMLElement>("#live")?.dataset["v"];
  if (live && version) live.dataset["v"] = version;
  if (page.title) document.title = page.title;
  replaceParts(page, sent);
  shownAt = Date.now();
}

export async function refresh(sent?: Element): Promise<void> {
  const res = await fetch(location.href);
  if (res.ok && new URL(res.url).pathname === location.pathname) show(await res.text(), sent);
}

/** What the page says of times, such as "5 minutes ago", gets old although nothing has changed. */
export const isOld = (): boolean => Date.now() - shownAt > 10 * 60_000;
