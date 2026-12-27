/**
 * What goes with every answer under /c/<token>/…, where a frame finds what it shows: the token, by which somebody may
 * read one version of a page for some minutes, and the policy that keeps the page in its sandbox. serve.ts answers.
 */
import { randomId } from "../core/encoding.ts";
import { sign, verify } from "../core/signed.ts";
import { leaseLive, renewLease } from "../pages/leases.ts";

/**
 * Lifetime of the token in /c/:token/, and of each renewal of its lease. A token in the frame
 * of a viewer page has a lease: the page renews it while it is open, so the frame keeps its URL
 * and the page in it is never reloaded. Any other token (a new tab, an editor) just runs out.
 */
export const CONTENT_TOKEN_SECONDS = 10 * 60;

export interface ContentToken {
  a: string; // page id
  v: number; // version
  exp: number; // unix seconds
  s?: string; // share nonce, for tokens minted by a public link; checked on every request
  u?: string; // the user a viewer token was minted for: macros show only what they may see
  l?: string; // lease id: after `exp` the token serves while content_leases says so
}

/** What a token opens, and for whom: somebody signed in (`user`), or whoever has the public link with this number (`share`). */
interface Opens {
  page: string;
  version: number;
  user?: string | undefined;
  share?: string;
  leased?: boolean;
}

export async function mintContentToken(
  secret: string,
  { page, version, user, share, leased }: Opens,
): Promise<{ token: string; exp: number }> {
  const exp = Math.floor(Date.now() / 1000) + CONTENT_TOKEN_SECONDS;
  const claims: ContentToken = { a: page, v: version, exp };
  if (share) claims.s = share;
  else if (user) claims.u = user;
  if (leased) claims.l = randomId();
  return { token: await sign(claims, secret), exp };
}

/** The claims of a token that may be used now: it has not run out, or its lease has not ended. */
export async function readContentToken(
  db: D1Database,
  secret: string,
  token: string,
  now = Date.now(),
): Promise<ContentToken | undefined> {
  const claims = await signedContentClaims(secret, token);
  if (!claims) return undefined;
  if (claims.exp * 1000 > now) return claims;
  return claims.l !== undefined && (await leaseLive(db, claims.l, now)) ? claims : undefined;
}

/** The claims of a token we signed, whether or not it has run out: for renewing its lease. */
export function signedContentClaims(secret: string, token: string): Promise<ContentToken | undefined> {
  return verify<ContentToken>(token, secret, 0); // a clock at 0 passes every expiry
}

/** Keeps a leased token serving for another CONTENT_TOKEN_SECONDS; returns when that ends. */
export async function renewContentLease(db: D1Database, lease: string): Promise<number> {
  const exp = Math.floor(Date.now() / 1000) + CONTENT_TOKEN_SECONDS;
  await renewLease(db, lease, exp);
  return exp;
}

/** Libraries that pages may load. Keep in sync with skills/rolltop-design/references/libraries.md. */
const SCRIPT_CDNS = ["https://cdnjs.cloudflare.com", "https://cdn.jsdelivr.net", "https://unpkg.com"];
const STYLE_HOSTS = [...SCRIPT_CDNS, "https://fonts.googleapis.com"];
const FONT_HOSTS = [...SCRIPT_CDNS, "https://fonts.gstatic.com"];

/**
 * The sandbox flags of the frame of a page. `allow-same-origin` is deliberately absent: the
 * page runs in an opaque origin, so it cannot read our cookies, our DOM or call our API as
 * the signed-in user, even though it is served from the same host.
 *
 * `allow-popups-to-escape-sandbox` lets a link with target="_blank" open an ordinary tab.
 * Without it the new tab inherits this sandbox, so another page or the sign-in page opened
 * from a link runs in an opaque origin and passkey sign-in fails with "Failed to fetch". The
 * page itself stays sandboxed, and anything under /c/ opened in that tab is sandboxed again by
 * its own Content-Security-Policy.
 */
export const SANDBOX_FLAGS =
  "allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals";

/**
 * `origin` is the site's own, which is what 'self' means. But in a sandboxed page Safari's engine does not take the site
 * for it: WebKit 26.6 and 27.2 refuse what such a page fetches from there (26.0 did not), so no Markdown page showed its
 * text, and no editor and no PDF opened. So the site stands by name beside every 'self'.
 */
function contentSecurityPolicy(origin: string, connect: string[]): string {
  const site = `'self' ${origin}`;
  return [
    `sandbox ${SANDBOX_FLAGS}`,
    `default-src ${site} data: blob:`,
    `script-src ${site} 'unsafe-inline' 'unsafe-eval' blob: ${SCRIPT_CDNS.join(" ")}`,
    `style-src ${site} 'unsafe-inline' ${STYLE_HOSTS.join(" ")}`,
    `font-src ${site} data: ${FONT_HOSTS.join(" ")}`,
    `img-src ${site} data: blob: ${SCRIPT_CDNS.join(" ")}`,
    `media-src ${site} data: blob:`,
    `connect-src ${[site, ...connect].join(" ")}`,
    `form-action ${site}`,
    `frame-ancestors ${site}`,
    `base-uri ${site}`,
  ].join("; ");
}

/** `connect` is where the page may fetch from besides the site itself. */
export function contentHeaders(origin: string, type: string, connect: string[] = []): Headers {
  return new Headers({
    "content-type": type,
    "content-security-policy": contentSecurityPolicy(origin, connect),
    // Requests from the opaque origin are cross-origin; the token in the path is the authorization.
    "access-control-allow-origin": "*",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "cache-control": "private, no-store",
    "cross-origin-resource-policy": "cross-origin",
  });
}
