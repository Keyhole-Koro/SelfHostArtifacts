/** The files of an HTML page while somebody changes its source. */
import { inAddress } from "../links.ts";

export interface SourceFile {
  readonly path: string;
  /** Its text as it was read, and as it is now. */
  readonly read: string;
  text: string;
  /** It could not be read, and stays as it is. */
  readonly failed?: boolean;
  /** It was put together with what somebody else has saved, so `read` is not what the site has. */
  readonly merged?: boolean;
}

/** The texts to save, by their path. */
export function changedIn(files: Iterable<SourceFile>): Record<string, string> {
  const changed = [...files].filter(({ read, text, failed, merged }) => !failed && (merged || text !== read));
  return Object.fromEntries(changed.map(({ path, text }) => [path, text]));
}

/**
 * What the preview shows for the page in the file `page`: its text, with changed styles and scripts in the place of the
 * links to them. All else loads as it is published, from the address `root`.
 */
export function previewOf(page: string, files: SourceFile[], root: string): string {
  const folder = page.slice(0, page.lastIndexOf("/") + 1);
  let html = files.find(({ path }) => path === page)?.text ?? "";
  for (const { path, read, text } of files) {
    if (path === page || text === read || !path.startsWith(folder)) continue;
    const address = `["']?(?:\\./)?${literally(path.slice(folder.length))}["']?`;
    if (/\.css$/i.test(path)) {
      const link = new RegExp(`<link\\b[^>]*\\bhref=${address}[^>]*>`, "gi");
      html = html.replace(link, () => `<style>${text}</style>`);
    } else if (/\.m?js$/i.test(path)) {
      const script = new RegExp(`<script\\b([^>]*?)\\bsrc=${address}([^>]*)>\\s*</script>`, "gi");
      const code = text.replace(/<\/script/gi, "<\\/script"); // as it is, that would end the element
      html = html.replace(script, (_, before, after) => `<script${before}${after}>${code}</script>`);
    }
  }
  // It belongs in the head. In a page without one it comes after the doctype, which counts only with nothing before it.
  const [before = ""] = /^.*?<head\b[^>]*>/is.exec(html) ?? /^\s*<!doctype\b[^>]*>/i.exec(html) ?? [];
  return `${before}<base href="${root}${inAddress(folder)}">${html.slice(before.length)}`;
}

/** A pattern for these very words. */
const literally = (words: string): string => words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
