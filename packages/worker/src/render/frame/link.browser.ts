/** A link in the document in a frame, and what a click on it asks for. For our two scripts that come with pages. */

/**
 * The link that an event is about. One in a drawing (SVG) has no `host` and no words in `target`: ask for attributes.
 * Selected words that are dragged are none, although they may be those of a link: then the event is about the text itself.
 */
export const linkAt = ({ target }: Event): Element | null =>
  target instanceof Element ? target.closest("a[href]") : null;

/** What it leads to, as the browser reads its address, <base> included. */
export function urlOf(link: Element): URL | undefined {
  try {
    return new URL(link.getAttribute("href") ?? "", document.baseURI);
  } catch {
    return undefined; // that is no address
  }
}

/** With a key held or another button, the person asks the browser for something, such as a new tab. */
export const isPlain = (e: MouseEvent): boolean =>
  e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
