/** The links in the page: what they lead to, and a click on one. */
import { isOpenToAll, leavingPublic } from "../../ui/sign-in-address.ts";
import { tell, tokenIn } from "../frame/line.browser.ts";
import { isPlain, leadToPresent, linkAt, urlOf } from "../frame/link.browser.ts";
import { pathOfPage, pdfScreen, type Target, targetOf } from "../links.ts";
import { step, stepToFile } from "./place.browser.ts";

/** The files of this page that are the first one of another, with that page's id. The Worker puts them in (../nav.ts). */
declare const PAGES: Record<string, string>;
const pages = new Map(Object.entries(PAGES));

/** By the address of this script, for the page may have given itself another path. */
export const token = tokenIn(new URL((document.currentScript as HTMLScriptElement).src).pathname);

const base = `/c/${token}/`;

/** What the site has for this link: a PDF of the page, or another page. */
export function targetOfLink(link: Element): Target | undefined {
  const url = urlOf(link);
  return url && targetOf(url, location.host, base, pages);
}

const isForHere = (link: Element): boolean => ["", "_self"].includes(link.getAttribute("target") ?? "");

/** Whether a link leads to another screen of the site, such as an issue or a project: all but the files of pages. */
function leadsToScreen(link: Element): boolean {
  const url = urlOf(link);
  return url !== undefined && url.host === location.host && !url.pathname.startsWith("/c/");
}

/** Goes where the link leads if that is another part of the page, or another file of it. */
function stepTo(link: Element): boolean {
  const url = urlOf(link);
  return url !== undefined && (step(url) || stepToFile(url, base));
}

/**
 * A click on a link to another page, or to a PDF of this one, opens a paper. For a PDF it does so wherever the link
 * wants it to open: in this sandbox, and in a tab of its own with our policy, not every browser shows one.
 */
export function openLinks(): void {
  document.addEventListener("click", (e) => {
    const link = linkAt(e);
    if (link) leadToPresent(link);
    if (!link || e.defaultPrevented || !isPlain(e)) return;
    const target = targetOfLink(link);
    if (target && "pdf" in target) {
      if (link.hasAttribute("download")) return;
      tell({ type: "artifact:paper", file: target.pdf, page: target.page });
    } else if (!isForHere(link)) {
      return;
    } else if (target) {
      tell({ type: "artifact:navigate", path: pathOfPage(target) });
    } else if (leadsToScreen(link)) {
      // No screen of the site lets itself be put into a frame: this one would show nothing in its place.
      link.setAttribute("target", "_blank");
      return;
    } else if (!stepTo(link)) {
      return;
    }
    e.preventDefault();
  });
}

/**
 * A link to a page of the site by its address, or to another screen of it, for whoever reads this page by its public
 * link: they may have no account, and are told that what the link leads to is not public. A file that this page has too
 * is open to them as it is, and so is what the site shows to everybody, such as another public link.
 */
function sayNotPublic(link: Element): void {
  const url = urlOf(link);
  if (!url || url.pathname.startsWith(base) || isOpenToAll(url.pathname)) return;
  link.setAttribute("href", url.origin + leavingPublic(url.pathname + url.search) + url.hash);
}

/**
 * Where nothing opens papers beside the page, the browser follows a link. But one to a PDF leads to our screen for it, as
 * not every browser shows one in this sandbox; and out of a frame what the site has opens in a tab, for no screen of the
 * site lets itself be put into one.
 */
export function leadLinks(isInFrame: boolean, isPublic: boolean): void {
  const lead = (e: MouseEvent) => {
    const link = linkAt(e);
    if (link) leadToPresent(link);
    if (!link || e.defaultPrevented || link.hasAttribute("download")) return;
    const target = targetOfLink(link);
    if (target || leadsToScreen(link)) {
      if (target && "pdf" in target) link.setAttribute("href", pdfScreen(base, target));
      else if (isPublic) sayNotPublic(link);
      if (isInFrame) link.setAttribute("target", "_blank");
    } else if (isPlain(e) && isForHere(link) && stepTo(link)) {
      e.preventDefault();
    }
  };
  document.addEventListener("click", lead);
  document.addEventListener("auxclick", lead); // the middle button
}
