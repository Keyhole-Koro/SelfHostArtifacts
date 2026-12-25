import { contentTypeFor } from "@artifact/shared/pages";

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

/** The address that a text is as a whole. */
export function asAddress(text: string): string | undefined {
  const words = text.trim();
  if (/^(?:https?:\/\/|mailto:|tel:)\S+$/i.test(words)) return words;
  const [address] = addressesAmong(words);
  return address?.from === 0 && address.to === words.length ? address.href : undefined;
}

const SITE = /^(?:[a-z\d-]+\.)+[a-z]{2,}(?::\d+)?(?:[/?#]\S*)?$/i;

/** What somebody may write where an address is asked for: the name of a site alone, too, or a page or a file here. */
export function typedAddress(text: string): string | undefined {
  const words = text.trim();
  if (/^[#/]\S+$/.test(words)) return words;
  if (!SITE.test(words)) return asAddress(words);
  // "boat.md" is a file beside the text.
  return words.includes("/") || !contentTypeFor(words) ? `https://${words}` : words;
}

/** The addresses that stand among words as they are: a page makes links of them. */
export function addressesAmong(words: string): { from: number; to: number; href: string }[] {
  return [...words.matchAll(ADDRESS)].map(({ 0: all, index }) => {
    const address = withoutEnd(all);
    const by = /^https?:/i.test(address) ? "" : /^www\./i.test(address) ? "http://" : "mailto:";
    return { from: index, to: index + address.length, href: by + address };
  });
}
