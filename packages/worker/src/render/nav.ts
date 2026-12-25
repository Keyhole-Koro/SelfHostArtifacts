/**
 * The script of every page (nav/nav.browser.ts): it does what the page and the screen around its frame do together, such
 * as opening a link beside the page.
 */
import { jsonInScript } from "../ui/inline.ts";
import script from "./nav/nav.browser.ts?script";

export const NAV_PATH = "!artifact/nav.js";

interface About {
  /**
   * The files that are the first one of another page, with that page's id: pages that were published together share all
   * files.
   */
  pages: Record<string, string>;
  /** Somebody reads the page by its public link. */
  isPublic: boolean;
}

/** What it knows of the page stays out of the page's own scope. */
export const navJs = ({ pages, isPublic }: About): string =>
  `(() => {\nconst PAGES = ${jsonInScript(pages)}, IS_PUBLIC = ${isPublic};\n${script}})();\n`;
