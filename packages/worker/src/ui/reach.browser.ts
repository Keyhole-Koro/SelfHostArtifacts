/** What our scripts ask of the site, and what the reader hears when nothing comes of it. */

import { all, csrf, make } from "./dom.browser.ts";
import { say } from "./frame/toast.browser.ts";
import { SCRIPT_WORDS } from "./frame/words.ts";
import type { Lang } from "./lang.ts";
import { movedTo, wayThere } from "./moved.browser.ts";
import { refusalWords } from "./refusal-words.ts";
import { signInAddress } from "./sign-in-address.ts";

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
  /** The origin at which the site is now, if it is not here any more (site/moved.ts). */
  moved: string | null;
}

/** For so long the site may say nothing. A line that is dead says so only by its silence. */
const PATIENCE = 20_000;
/** What is sent takes its time on a slow line: so many bytes go through in a second there at the least. */
const SLOWEST = 10_000;

const sizeOf = (body: RequestInit["body"]): number =>
  typeof body === "string"
    ? body.length
    : body instanceof Blob
      ? body.size
      : body instanceof URLSearchParams
        ? body.toString().length
        : 0;

/**
 * Undefined when the site cannot be reached, or need not be any more (`what.signal`), or when nothing has come from it
 * for too long: neither the beginning of its answer nor, after that, more of it.
 */
export async function reach(address: string, what: RequestInit = {}): Promise<Answer | undefined> {
  const stop = new AbortController();
  const giveUp = () => stop.abort();
  if (what.signal?.aborted) return undefined;
  what.signal?.addEventListener("abort", giveUp);
  let silent = setTimeout(giveUp, PATIENCE + (sizeOf(what.body) / SLOWEST) * 1000);
  const heard = () => {
    clearTimeout(silent);
    silent = setTimeout(giveUp, PATIENCE);
  };
  try {
    const answer = await fetch(address, { headers: { accept: "text/html" }, ...what, signal: stop.signal });
    const { ok, status, url, headers } = answer;
    return {
      ok,
      status,
      url: new URL(url),
      text: await textOf(answer, heard),
      refused: headers.get("x-refused"),
      about: headers.get("x-about"),
      moved: headers.get("x-moved"),
    };
  } catch {
    return undefined;
  } finally {
    clearTimeout(silent);
    what.signal?.removeEventListener("abort", giveUp);
  }
}

/** The text of an answer. `heard` is told of every piece of it that comes. */
async function textOf(answer: Response, heard: () => void): Promise<string> {
  heard();
  const pieces = answer.body?.getReader();
  if (!pieces) return answer.text();
  const read = new TextDecoder();
  let text = "";
  for (;;) {
    const { done, value } = await pieces.read();
    if (done) return text + read.decode();
    heard();
    text += read.decode(value, { stream: true });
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

/** Where one signs in, and comes back to this screen. */
export const signInAt = (): string => signInAddress(location.pathname + location.search);

/**
 * Says why nothing has come of what was sent, and what can be done about it. `wrote`: it had words of the reader in it,
 * which are kept on this device (drafts.browser.ts).
 */
export function sayWhy(answer: Answer | undefined, wrote = false): void {
  if (!answer) say(t.notSent);
  else if (answer.moved) say(wordsOf(answer), wayThere(movedTo(answer.moved), wrote));
  else if (isSignedOut(answer))
    say(wrote ? t.signedOutWriting : t.signedOut, make("a", { href: signInAt() }, t.signIn));
  else {
    const { about } = answer;
    const isElsewhere = about && about !== location.pathname;
    say(wordsOf(answer), isElsewhere ? make("a", { href: about }, t.show) : undefined);
  }
}

const wordsOf = ({ status, text, refused }: Answer): string => refusalWords(status, text, lang, refused);

/** Sends something that is no form, and gets what the site makes of it. Undefined, and the reader knows why, if nothing. */
export async function ask<T>(address: string, body: BodyInit, type = "application/json"): Promise<T | undefined> {
  const answer = await post(address, (token) => ({ headers: { "x-csrf": token, "content-type": type }, body }));
  if (answer?.ok && !isSignedOut(answer)) return JSON.parse(answer.text);
  sayWhy(answer);
  return undefined;
}
