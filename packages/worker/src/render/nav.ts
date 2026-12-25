/**
 * The script of every page in the viewer (nav/nav.browser.ts): it does what the page and the screen around its frame do
 * together, such as opening a link beside the page.
 */
import { jsonInScript } from "../ui/inline.ts";
import script from "./nav/nav.browser.ts?script";

export const NAV_PATH = "!artifact/nav.js";

/**
 * `pages` are the files that are the first one of another page, with that page's id: pages that were published together
 * share all files. They stay out of the page's own scope.
 */
export const navJs = (pages: Record<string, string>): string =>
  `(() => {\nconst PAGES = ${jsonInScript(pages)};\n${script}})();\n`;
