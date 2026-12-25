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

const ADDRESS = /(?:https?:\/\/|www\.)[a-z\d-][^\s<]*|[\w.+-]+@[\w-]+(?:\.[\w-]*[a-z\d])+(?![\w-])/gi;
/** Without the signs at the end of a sentence. */
function withoutEnd(address: string): string {
  const closes = address.endsWith(")") && address.split(")").length > address.split("(").length;
  return closes || /[?!.,:;*_~'"]$/.test(address) ? withoutEnd(address.slice(0, -1)) : address;
}

/** The addresses that stand among words as they are: a page makes links of them. */
export function addressesAmong(words: string): { from: number; to: number; href: string }[] {
  return [...words.matchAll(ADDRESS)].map(({ 0: all, index }) => {
    const address = withoutEnd(all);
    const by = /^https?:/i.test(address) ? "" : /^www\./i.test(address) ? "http://" : "mailto:";
    return { from: index, to: index + address.length, href: by + address };
  });
}
