/** A link in the document in a frame, and what a click on it asks for. For our two scripts that come with pages. */

/**
 * The link that an event is about. One in a drawing (SVG) has no `host` and no words in `target`: ask for attributes.
 * Selected words that are dragged are none, although they may be those of a link: then the event is about the text itself.
 */
export const linkAt = ({ target }: Event): Element | null =>
  target instanceof Element ? target.closest("a[href]") : null;

/** The hosts at which the site was before. The Worker puts them in (../nav.ts). */
declare const FORMER: readonly string[];

/** Its address as the browser reads it, <base> included. */
function writtenIn(link: Element): URL | undefined {
  try {
    return new URL(link.getAttribute("href") ?? "", document.baseURI);
  } catch {
    return undefined; // that is no address
  }
}

const isFormer = (url: URL | undefined): url is URL => !!url && FORMER.includes(url.host);

/** What it leads to. An address from before the site has moved means the one that the same thing has now. */
export function urlOf(link: Element): URL | undefined {
  const url = writtenIn(link);
  return isFormer(url) ? new URL(location.origin + url.pathname + url.search + url.hash) : url;
}

/** Has it lead there also for what the browser does with it by itself. */
export function leadToPresent(link: Element): void {
  if (isFormer(writtenIn(link))) link.setAttribute("href", urlOf(link)!.href);
}

/** With a key held or another button, the person asks the browser for something, such as a new tab. */
export const isPlain = (e: MouseEvent): boolean =>
  e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
