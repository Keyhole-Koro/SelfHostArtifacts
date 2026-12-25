/** The links in the page: what they lead to, and a click on one. */
import { tell, tokenIn } from "../frame/line.browser.ts";
import { isPlain, linkAt, urlOf } from "../frame/link.browser.ts";
import { pathOfPage, type Target, targetOf } from "../links.ts";
import { step } from "./place.browser.ts";

/** The files of this page that are the first one of another, with that page's id. The Worker puts them in (../nav.ts). */
declare const PAGES: Record<string, string>;
const pages = new Map(Object.entries(PAGES));

/** By the address of this script, for the page may have given itself another path. */
export const token = tokenIn(new URL((document.currentScript as HTMLScriptElement).src).pathname);

/** What the screen around the page can open for this link. */
export function targetOfLink(link: Element): Target | undefined {
  const url = urlOf(link);
  return url && targetOf(url, location.host, `/c/${token}/`, pages);
}

/**
 * A click on a link to another page, or to a PDF of this one, opens a paper. For a PDF it does so wherever the link
 * wants it to open: in this sandbox, and in a tab of its own with our policy, not every browser shows one.
 */
export function openLinks(): void {
  document.addEventListener("click", (e) => {
    const link = linkAt(e);
    if (!link || e.defaultPrevented || !isPlain(e)) return;
    const target = targetOfLink(link);
    const isForHere = ["", "_self"].includes(link.getAttribute("target") ?? "");
    if (target && "pdf" in target) {
      if (link.hasAttribute("download")) return;
      tell({ type: "artifact:paper", file: target.pdf, page: target.page });
    } else if (target && isForHere) {
      tell({ type: "artifact:navigate", path: pathOfPage(target) });
    } else {
      const url = urlOf(link);
      if (target || !isForHere || !url || !step(url)) return;
    }
    e.preventDefault();
  });
}
