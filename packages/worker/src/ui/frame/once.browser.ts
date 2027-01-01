/**
 * The key of a send. When no answer comes, the browser cannot know whether the site has got what was sent. So a form goes
 * with a key that was made for this send (`once` in accounts/session.ts): sent again with the same key, it makes nothing
 * a second time, and leads to where the first one led. The key stays the same for as long as the same words go to the
 * same address and no answer has come: also after the page was loaded anew, in this tab.
 */
import { keep, kept } from "../kept.browser.ts";

interface Send {
  key: string;
  /** What was sent with it. */
  what: string;
}
/** Those without an answer, by where they went. In a browser that keeps nothing, for as long as the page stands. */
const waiting = new Map<string, Send>();
/** More than this is not kept beside the page: the next page makes another key for it. */
const MOST = 200_000;

const nameOf = (address: string): string => `sends:${new URL(address, location.href).pathname}`;

function before(name: string): Send | undefined {
  try {
    return waiting.get(name) ?? JSON.parse(kept(name, "sessionStorage") ?? "null") ?? undefined;
  } catch {
    return undefined;
  }
}

/** The key for these fields on their way to this address. */
export function sendKey(address: string, fields: URLSearchParams): string {
  const [name, sent] = [nameOf(address), new URLSearchParams(fields)];
  // What the frame adds to a form is not what the reader sends.
  for (const ours of ["csrf", "once"]) sent.delete(ours);
  const what = sent.toString();
  const known = before(name);
  if (known?.what === what) return known.key;
  const key = [...crypto.getRandomValues(new Uint8Array(16))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  waiting.set(name, { key, what });
  keep(name, what.length > MOST ? null : JSON.stringify({ key, what }), "sessionStorage");
  return key;
}

/** The site has answered what went to this address: the next send there is another one. */
export function isAnswered(address: string): void {
  waiting.delete(nameOf(address));
  keep(nameOf(address), null, "sessionStorage");
}
