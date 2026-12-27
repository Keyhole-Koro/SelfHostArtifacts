/**
 * A page that was begun just now (pages/screens/new.ts) and never saved. It is there already, with what it began with:
 * the editor needs a page to write in. But whoever gives it up has not wanted it, and nobody should have to clear such
 * pages away by hand. So Cancel takes it away again, to the trash, and says so with the way back. Whoever only goes
 * elsewhere may come back to it: then it stays, which is said too, with the way to take it away.
 *
 * Only whoever may move pages to the trash can do that. For the others the page stays, and they are told.
 */
import { make } from "../../ui/dom.browser.ts";
import { say } from "../../ui/frame/toast.browser.ts";
import { goTo } from "../../ui/go.browser.ts";
import { keep, kept } from "../../ui/kept.browser.ts";
import type { Lang } from "../../ui/lang.ts";
import { isSignedOut, post, sayWhy } from "../../ui/reach.browser.ts";
import { EDIT_WORDS } from "./words.ts";

const t = EDIT_WORDS[document.documentElement.lang as Lang];

export interface Begun {
  /** The id of the page, and what it is called. */
  page: string;
  title: string;
  /** The list that it is in, to which one is led when it is gone. */
  list: string;
  mayRemove: boolean;
}

const nameOf = (page: string): string => `begun:${page}`;

/**
 * What the server has said at the link that gives up (screens/edit.ts), or what this window knows from before: the address
 * says it only once, and the screen may be loaded anew.
 */
export function begunAt(page: string, link: HTMLElement | null): Omit<Begun, "title"> | undefined {
  const { fresh, mayRemove } = link?.dataset ?? {};
  if (fresh !== undefined)
    keep(nameOf(page), JSON.stringify({ list: fresh, mayRemove: mayRemove !== undefined }), "sessionStorage");
  try {
    const known = JSON.parse(kept(nameOf(page), "sessionStorage") ?? "null") as Omit<Begun, "page" | "title"> | null;
    return known ? { page, list: String(known.list), mayRemove: known.mayRemove === true } : undefined;
  } catch {
    return undefined;
  }
}

/** It is saved, and a page like any other from now on. */
export function forgetBegun(page: string): void {
  keep(nameOf(page), null, "sessionStorage");
}

const sendForm = (address: string, fields: Record<string, string> = {}) =>
  post(address, (token) => ({ body: new URLSearchParams({ ...fields, csrf: token }) }));

/** Moves it to the trash, as long as it is as it began. False, and the reader knows why, when nothing came of it. */
export async function takeAway({ page }: Begun): Promise<boolean> {
  const answer = await sendForm(`/a/${page}/trash`, { if_version: "1" });
  if (answer?.ok && !isSignedOut(answer)) return true;
  sayWhy(answer);
  return false;
}

/** Says that it is gone, with the way back to it: into its editor, with what `before` brings back. */
export function sayGone(begun: Begun, before: () => void = () => {}): void {
  const undo = async () => {
    const answer = await sendForm(`/settings/trash/pages/${begun.page}/restore`);
    if (!answer?.ok || isSignedOut(answer)) return sayWhy(answer);
    before();
    goTo(`/a/${begun.page}/edit`);
  };
  say(t.neverSaved(begun.title), make("button", { type: "button", onclick: undo }, t.undo));
}

/** Says, on the screen that one has gone to, that it is still there, with the way to take it away. */
export function sayStays(begun: Begun): void {
  const remove = async () => {
    if (!(await takeAway(begun))) return;
    // The screen may list it. It says that it is gone once it shows that.
    document.addEventListener("turned", () => sayGone(begun), { once: true });
    goTo(location.pathname + location.search, "replace");
  };
  const button = begun.mayRemove ? make("button", { type: "button", onclick: remove }, t.toTrash) : undefined;
  say(t.begunStays(begun.title), button);
}
