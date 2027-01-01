/**
 * Where somebody was last in a page, in this window: reading it, or writing in it. The page and its editor are two
 * screens that show the same words, so each opens where one was on the other (rule: the place is kept). It is told in
 * words (render/preview/pressed.ts), for a text in the editor is as high as the page only by chance.
 */
import { type Place, placeIn } from "../../render/preview/pressed.ts";
import { keep, kept } from "../../ui/kept.browser.ts";

/** Who was there: the page itself goes only to where somebody wrote, and has its own way back to where they read. */
type Who = "reader" | "writer";

/** After this long, somebody who opens the page begins at its top again. */
const LASTS = 36e5;

const nameOf = (page: string): string => `place:${page}`;

/** `page` is the id of the page. */
export function keepPlace(page: string, place: Place, by: Who): void {
  keep(nameOf(page), JSON.stringify({ ...place, by, when: Date.now() }), "sessionStorage");
}

export function forgetPlace(page: string): void {
  keep(nameOf(page), null, "sessionStorage");
}

/** Where they were, if that is known. With `by`, only if they were there as that. */
export function placeAt(page: string, by?: Who): Place | undefined {
  try {
    const told = JSON.parse(kept(nameOf(page), "sessionStorage") ?? "null") as { by?: Who; when?: number } | null;
    if (!told || (by && told.by !== by) || !(Number(told.when) > Date.now() - LASTS)) return undefined;
    return placeIn(told);
  } catch {
    return undefined;
  }
}
