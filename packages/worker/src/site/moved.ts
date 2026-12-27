/**
 * What the site answers at a host where it was before (FORMER_HOSTS). Whoever opens an address is led to the same one at the
 * present host. Programs, GitHub and the secrets that were handed over go on as they were: a program cannot be told to ask
 * elsewhere, and the key to a secret is in a browser under the old address. Everything else came from a tab that was open
 * when the site moved. Nobody is signed in here any more, so it is told that nothing was done, and where to go.
 */
import { HOSTS_HEADER } from "@rolltop/shared";
import type { Context, MiddlewareHandler } from "hono";
import type { AppEnv } from "../core/app.ts";
import { pageSecurity } from "../core/security.ts";
import { movedInFrame } from "../render/refused.ts";
import { aloneScreen } from "../ui/alone.ts";
import { type Html, html } from "../ui/html.ts";
import { langOf } from "../ui/lang.ts";
import { MOVED_WORDS } from "../ui/moved-words.ts";
import { title } from "../ui/parts.ts";
import { visitOf } from "../ui/screen.ts";
import { FRAME_WORDS } from "../ui/words.ts";
import { LOST_WORDS } from "./moved-words.ts";

/** What goes on here: for programs, for the screens of secrets, for signing in with a passkey of this host, and what they load. */
const GOES_ON = /^\/(?:api\/v1|hooks|secret|assets|auth\/passkey\/login)\/|^\/auth\/former$/;

const FRAMES = new Set(["iframe", "frame", "embed", "object"]);

/** Tells programs at which hosts the site is and was, on every answer, so that the command can move by itself. */
export const sayHosts: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next();
  const { origins } = c.var.config;
  if (origins.length > 1) c.header(HOSTS_HEADER, origins.map((origin) => new URL(origin).host).join(", "));
};

export const moved: MiddlewareHandler<AppEnv> = async (c, next) => {
  const { origin, origins } = c.var.config;
  const [present = origin] = origins;
  const { pathname, search } = new URL(c.req.url);
  if (origin === present || GOES_ON.test(pathname)) return next();

  const { method } = c.req;
  if (method === "GET" && pathname === "/.well-known/webauthn") return relatedOrigins(present);
  const reads = method === "GET" || method === "HEAD";
  // An origin and a path make one address, however many slashes the path begins with.
  const there = present + pathname + search;
  const dest = c.req.header("sec-fetch-dest");
  if (reads && isVisit(dest, c.req.header("sec-fetch-mode")))
    return new Response(null, { status: 302, headers: { location: there, "cache-control": "no-store" } });
  if (reads && dest && FRAMES.has(dest)) return inFrame(c, present, there);
  return toTab(c, present, reads);
};

/**
 * Lets the passkeys that were made for this host sign in where the site is now (Related Origin Requests). Browsers take it
 * only as plain JSON, and only without being led on.
 */
const relatedOrigins = (present: string): Response =>
  new Response(JSON.stringify({ origins: [present] }), {
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

/**
 * Somebody opens an address, or downloads what it names, or it is no browser at all. A script could not follow to another
 * site, and would tell that the site cannot be reached.
 */
const isVisit = (dest: string | undefined, mode: string | undefined): boolean =>
  !dest || dest === "document" || (dest === "empty" && mode === "navigate");

const answersOfMoved = (present: string) => ({
  "x-refused": "moved",
  "x-moved": present,
  "cache-control": "no-store",
});

const inFrame = (c: Context<AppEnv>, present: string, there: string): Response =>
  c.html(movedInFrame(langOf(c.req.header("accept-language")), new URL(present).host, there), 410, {
    ...answersOfMoved(present),
    "content-security-policy":
      "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'",
    "referrer-policy": "no-referrer",
  });

/** What people write in the forms of the site, and the texts that its scripts send. */
const WRITTEN = ["title", "name", "description", "body", "markdown", "source", "link", "link_title", "other"] as const;
const SENT = [...WRITTEN, "text", "files"];
/** More than this is no form that somebody has filled in. */
const MAX_BYTES = 8 * 1024 * 1024;

/** The body of a request. Nobody has to be signed in to send one here, so no more of it is read than a form can have. */
async function bodyOf({ body }: Request): Promise<Blob | undefined> {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let bytes = 0;
  if (body)
    for await (const part of body) {
      bytes += part.byteLength;
      if (bytes > MAX_BYTES) return undefined; // which ends the reading
      parts.push(part);
    }
  return new Blob(parts);
}

/** What came along, if it is a form or JSON. */
async function sentIn({ req }: Context<AppEnv>): Promise<Record<string, unknown>> {
  const type = req.header("content-type") ?? "";
  try {
    const body = new Response(await bodyOf(req.raw), { headers: { "content-type": type } });
    const sent = type.startsWith("application/json") ? await body.json() : Object.fromEntries(await body.formData());
    return sent && typeof sent === "object" ? { ...sent } : {};
  } catch {
    return {}; // Whatever it was, it is not saved.
  }
}

const isWritten = (value: unknown): boolean =>
  typeof value === "string" ? value.trim() !== "" : !!value && typeof value === "object";

async function toTab(c: Context<AppEnv>, present: string, reads: boolean): Promise<Response> {
  const { host } = new URL(present);
  const sent = reads ? {} : await sentIn(c);
  const visit = visitOf(c);
  const [t, ways] = [LOST_WORDS[visit.lang], MOVED_WORDS[visit.lang]];
  const isForm =
    !reads &&
    (c.req.header("sec-fetch-dest") ?? "document") === "document" &&
    !!c.req.header("accept")?.includes("text/html");
  if (!isForm) {
    const says = SENT.some((name) => isWritten(sent[name])) ? ways.unsaved(host) : ways.unchanged(host);
    return c.json({ error: says }, 410, answersOfMoved(present));
  }

  // The form has left its page, and going back would bring an empty one. Another site could send one too: its words are not
  // repeated as if they were from here.
  const { origin } = c.var.config;
  const own = c.req.header("origin") === origin;
  const words = WRITTEN.flatMap((name) => {
    const value = sent[name];
    return own && typeof value === "string" && isWritten(value) ? [{ name, value }] : [];
  });
  const from = c.req.header("referer") ?? "";
  const there = from.startsWith(`${origin}/`) ? present + from.slice(origin.length) : `${present}/`;
  const inner = html`<p>${title(words.length ? t.lost(host) : t.nothing(host))}</p>${words.map(({ name, value }) =>
    toCopy(name, t.fields[name], value, FRAME_WORDS[visit.lang]),
  )}<p class="acts"><a class="btn go" href="${there}">${ways.open}</a></p>`;
  await pageSecurity(c, async () => {
    c.res = await c.html(aloneScreen(visit, { heading: t.moved, inner }), 410, answersOfMoved(present));
  });
  return c.res;
}

const toCopy = (name: string, label: string, value: string, words: { copy: string; copied: string }): Html =>
  html`<div class="field"><span class="named"><label for="sent-${name}">${label}</label><button type="button" class="btn" data-copy-from="sent-${name}" data-copied="${words.copied}">${words.copy}</button></span><textarea id="sent-${name}" rows="2" readonly>${`\n${value}`}</textarea></div>`;
