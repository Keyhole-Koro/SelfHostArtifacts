/**
 * The files that a text names, such as a picture: `![Boat](boat.svg)`. Such a path counts from the file that the text is
 * in, but a browser counts from the page that it shows, and that is doc.html in a folder of ours. <base> would tell it
 * the right folder, and break the links to a section of the page.
 */
import { all } from "../../ui/dom.browser.ts";

/** Where the files of a text are: in `folder`. Or not here, when it is the text of `page`, which another page embeds. */
export type Files = { folder: string } | { page: string };

/** How a path begins. A section (#…), /a/… and https://… do not depend on the file that they are in. */
const PATH = String.raw`(?![a-z][a-z\d+.-]*:)[\w.~@+%-]`;
const ONE = new RegExp(`^${PATH}`, "i");
/** For each kind of screen one: "boat.png 1x, boat-2.png 2x". */
const SEVERAL = new RegExp(String.raw`(?<=^|,\s+)${PATH}`, "gi");

/**
 * Gives what was drawn of a text, and is not in the page yet, the addresses of its files. A link to one opens a tab, for
 * here the file would take the place of the page; a PDF opens beside it all the same (nav/links.browser.ts). When the
 * files are not here, a link leads to the page that has them, and in place of a picture are its words.
 */
export function findFiles(drawn: DocumentFragment, files: Files): void {
  for (const element of all<Element>("*", drawn)) {
    const isLink = element.matches("a, area");
    for (const name of ["href", "xlink:href", "src", "srcset", "poster"]) {
      const value = element.getAttribute(name) ?? "";
      const paths = name === "srcset" ? SEVERAL : ONE;
      if (value.search(paths) < 0) continue;
      if ("folder" in files) {
        element.setAttribute(name, value.replace(paths, `${files.folder}$&`));
        if (isLink) element.setAttribute("target", "_blank");
      } else if (isLink) {
        element.setAttribute(name, files.page);
      } else {
        element.removeAttribute(name);
      }
    }
  }
}
