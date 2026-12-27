/** What our scripts ask of the site, and what the reader hears when nothing comes of it. */
import { all, csrf, make } from "./dom.browser.ts";
import { say } from "./frame/toast.browser.ts";
import { SCRIPT_WORDS } from "./frame/words.ts";
import type { Lang } from "./lang.ts";
import { refusalWords } from "./refusal-words.ts";

const lang = document.documentElement.lang as Lang;
const t = SCRIPT_WORDS[lang];

export interface Answer {
  ok: boolean;
  status: number;
  /** Where it has led to. */
  url: URL;
  text: string;
  /** The code of a refusal (ui/refused.ts). */
  refused: string | null;
  /** The address of what the refusal is about. */
  about: string | null;
}

/** Undefined when the site cannot be reached, or need not be any more. */
export async function reach(address: string, what: RequestInit = {}): Promise<Answer | undefined> {
  try {
    const answer = await fetch(address, { headers: { accept: "text/html" }, ...what });
    const { ok, status, url, headers } = answer;
    const [refused, about] = [headers.get("x-refused"), headers.get("x-about")];
    return { ok, status, url: new URL(url), text: await answer.text(), refused, about };
  } catch {
    return undefined;
  }
}

/** A screen as the server has written it, without what is there for browsers that run no scripts: it would come to life. */
export function pageOf(text: string): Document {
  const page = new DOMParser().parseFromString(text, "text/html");
  for (const other of all("noscript", page)) other.remove();
  return page;
}

/**
 * Sends `what` a token makes. Whoever has signed in again since this screen was drawn has another token now than it. Then
 * it goes once more.
 */
export async function post(address: string, what: (token: string) => RequestInit): Promise<Answer | undefined> {
  const answer = await reach(address, { method: "post", ...what(csrf()) });
  if (answer?.status !== 403) return answer;
  const token = csrf(pageOf((await reach(location.href))?.text ?? ""));
  if (!token || token === csrf()) return answer;
  return reach(address, { method: "post", ...what(token) });
}

/** It was led to where one signs in. */
export const isSignedOut = ({ url }: Answer): boolean => url.pathname.startsWith("/auth/");

/**
 * Says why nothing has come of what was sent, and what can be done about it. `wrote`: it had words of the reader in it,
 * which are kept on this device (drafts.browser.ts).
 */
export function sayWhy(answer: Answer | undefined, wrote = false): void {
  if (!answer) say(t.notSent);
  else if (isSignedOut(answer)) {
    const back = encodeURIComponent(location.pathname + location.search);
    say(wrote ? t.signedOutWriting : t.signedOut, make("a", { href: `/auth/login?next=${back}` }, t.signIn));
  } else {
    const { status, text, about, refused } = answer;
    const isElsewhere = about && about !== location.pathname;
    say(refusalWords(status, text, lang, refused), isElsewhere ? make("a", { href: about }, t.show) : undefined);
  }
}

/** Sends something that is no form, and gets what the site makes of it. Undefined, and the reader knows why, if nothing. */
export async function ask<T>(address: string, body: BodyInit, type = "application/json"): Promise<T | undefined> {
  const answer = await post(address, (token) => ({ headers: { "x-csrf": token, "content-type": type }, body }));
  if (answer?.ok && !isSignedOut(answer)) return JSON.parse(answer.text);
  sayWhy(answer);
  return undefined;
}
