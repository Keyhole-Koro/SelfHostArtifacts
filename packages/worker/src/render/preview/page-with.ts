/** A page with the files that somebody is changing as they are now, although the site has none of that yet. */
import { folderOf, inAddress } from "../links.ts";
import { HIDDEN, valueIn, without } from "./html.ts";

/** The texts of files, by their paths. */
export type Texts = Readonly<Record<string, string>>;

/**
 * The page in the file `page`. Of the others in `texts`, its styles, scripts and drawings stand in the place of the links
 * to them. All else it loads as it is published, from the address `root`. `first` comes before anything of its own.
 */
export function pageWith(page: string, texts: Texts, root: string, first = ""): string {
  /** The file that an address in the page leads to, if it is among them. */
  const changed = (address: string | undefined): { path: string; text: string } | undefined => {
    const path = address === undefined ? undefined : fileAt(address, page);
    return path !== undefined && path !== page && Object.hasOwn(texts, path) ? { path, text: texts[path]! } : undefined;
  };
  const atEnd: string[] = [];
  const html = (texts[page] ?? "").replace(HIDDEN, (all, element, its, _inner, tag, attributes) => {
    if (/^script$/i.test(element)) {
      const file = changed(valueIn(its, "src"));
      if (!file) return all;
      const code = `<script${without(its, "src")}>${asScript(file.text, addressOf(file.path, page, root))}</script>`;
      // One that waits for the whole page does so only as long as it is a file. A module always does.
      if (!/\sdefer\b/i.test(its) || valueIn(its, "type") === "module") return code;
      atEnd.push(code);
      return "";
    }
    if (/^link$/i.test(tag) && /\bstylesheet\b/i.test(valueIn(attributes, "rel") ?? "")) {
      const file = changed(valueIn(attributes, "href"));
      const media = valueIn(attributes, "media");
      if (file)
        return `<style${media ? ` media="${media}"` : ""}>${asStyle(file.text, addressOf(file.path, page, root))}</style>`;
    }
    if (/^img$/i.test(tag)) {
      const file = changed(valueIn(attributes, "src"));
      if (file && /\.svg$/i.test(file.path))
        return `<img${without(attributes, "src", `src="data:image/svg+xml,${encodeURIComponent(file.text)}"`)}>`;
    }
    return all;
  });
  // It belongs in the head. In a page without one it comes after the doctype, which counts only with nothing before it.
  const [before = ""] = /^.*?<head\b[^>]*>/is.exec(html) ?? /^\s*<!doctype\b[^>]*>/i.exec(html) ?? [];
  const base = `<base href="${root}${inAddress(folderOf(page))}">`;
  return `${before}${base}${first}${html.slice(before.length)}${atEnd.join("")}`;
}

const HERE = "https://here.invalid/";

/** The path of the file that an address in the file `page` leads to. */
function fileAt(address: string, page: string): string | undefined {
  if (/^\s*(\/|#|$)/.test(address)) return undefined; // the site itself, or this very page
  try {
    const { href, pathname } = new URL(address, HERE + inAddress(page));
    return href.startsWith(HERE) ? decodeURIComponent(pathname.slice(1)) : undefined;
  } catch {
    return undefined; // that is no address
  }
}

/** Where the files beside one are, if that is another folder than the page's: from there it names them. */
const addressOf = (path: string, page: string, root: string): string =>
  folderOf(path) === folderOf(page) ? "" : root + inAddress(folderOf(path));

const asStyle = (css: string, folder: string): string =>
  (
    (folder &&
      css.replace(/((?:url\(\s*|@import\s+)["']?)(?!url\(|[a-z][a-z\d+.-]*:|[/#"'\s])/gi, (at) => at + folder)) ||
    css
  )
    // As it is, that would end the element.
    .replace(/<\/style/gi, "<\\/style");

const asScript = (code: string, folder: string): string =>
  ((folder && code.replace(/(\b(?:from|import)\s*\(?\s*["'])(?=\.\.?\/)/g, (at) => at + folder)) || code).replace(
    /<\/script/gi,
    "<\\/script",
  );
