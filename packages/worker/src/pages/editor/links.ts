/** Where a link in a text leads, if a page may open that: no script does as the address of a link. */
export function urlToOpen(href: string): string | undefined {
  try {
    // Read as the browser reads it, which leaves out line breaks and the like.
    const { protocol } = new URL(href, "https://page.invalid/a/");
    return ["http:", "https:", "mailto:", "tel:"].includes(protocol) ? href : undefined;
  } catch {
    return undefined;
  }
}
