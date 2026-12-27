import type { RailProject } from "../../ui/frame.ts";
import { addressWith, type Screen } from "../../ui/screen.ts";
import type { PageLook } from "../reading.ts";

/** A page as its screen shows it: all parts of the screen take this. */
export interface PageShown extends PageLook {
  screen: Screen;
  /** All projects that the reader sees. */
  projects: readonly RailProject[];
  open: PageLook["open"];
  beside: BesideIt;
}

/** The parts of the panel beside a page. */
export type Tab = "comments" | "about" | "versions";
/** The lines in what is known of a page that an address can open. */
const LINES = ["access", "share", "move"] as const;
export type Line = (typeof LINES)[number];

/** What stands beside the page: nothing, a part, or a part with one of its lines open. */
export interface BesideIt {
  tab?: Tab;
  line?: Line;
}

/** Words of addresses from before, for what is among the things that are known of a page now. */
const ONCE = ["labels", "new"];

export function besideIn({ searchParams }: URL): BesideIt {
  const has = (word: string) => searchParams.has(word);
  if (has("comments")) return { tab: "comments" };
  if (has("versions")) return { tab: "versions" };
  const line = LINES.find(has);
  if (line) return { tab: "about", line };
  return has("about") || ONCE.some(has) ? { tab: "about" } : {};
}

/** What changes in an address so that something else stands beside the page; without a word, nothing. */
export function besideWords(word?: Tab | Line): Record<string, 1 | null> {
  const none = Object.fromEntries(
    ["comments", "versions", "before", "about", ...LINES, ...ONCE].map((one) => [one, null]),
  );
  return { ...none, ...(word && { [word]: 1 }) };
}

/** The address of the same page with something else beside it; without a word, with nothing. */
export const besideAddress = ({ screen }: Pick<PageShown, "screen">, word?: Tab | Line): string =>
  addressWith(screen.url, besideWords(word));

/** Under what a browser keeps the text that they are writing for a page (../editor/drafts.browser.ts). */
export const draftName = ({ userId }: Pick<Screen["viewer"], "userId">, page: string): string =>
  `write:${userId}:${page}`;

/** And what they have filled in where they read it, when it could not be saved (../script/filling.browser.ts). */
export const fillName = ({ userId }: Pick<Screen["viewer"], "userId">, page: string): string =>
  `fill:${userId}:${page}`;

export const isRestricted = ({ path }: Pick<PageShown, "path">): boolean => path.some(({ restriction }) => restriction);
