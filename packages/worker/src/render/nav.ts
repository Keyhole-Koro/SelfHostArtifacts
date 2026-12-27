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
  origins: readonly string[];
}

/** The hosts at which the site was before, for frame/link.browser.ts. */
export const formerHosts = ([, ...former]: readonly string[]): string =>
  `const FORMER = ${jsonInScript(former.map((origin) => new URL(origin).host))};`;

/** What it knows of the page stays out of the page's own scope. */
export const navJs = ({ pages, isPublic, origins }: About): string =>
  `(() => {\nconst PAGES = ${jsonInScript(pages)}, IS_PUBLIC = ${isPublic};\n${formerHosts(origins)}\n${script}})();\n`;
