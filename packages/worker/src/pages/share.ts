import { audit } from "../core/audit.ts";
import { base64url, fromBase64url, randomToken, utf8 } from "../core/encoding.ts";
import { Refusal } from "../core/refusal.ts";
import type { Work } from "../core/work.ts";
import { type ArtifactRow, clearShare, getArtifact, getVersion, setShare, type VersionRow } from "./store.ts";

/**
 * The public link of a page, /s/<id>/<key>: whoever has it reads the page without signing in. The key is made from a
 * number that is stored with the page, so that a new number ends the links that were given out before.
 */

/** How long a public link stays open after it is created or extended. */
export const SHARE_DAYS = 30;

interface Shareable {
  id: string;
  share_nonce: string | null;
  share_expires_at: string | null;
}

type Shared<Page extends Shareable> = Page & { share_nonce: string; share_expires_at: string };

/** Whether a page has a public link that has not expired. */
export const shareActive = <Page extends Shareable>(page: Page, now = Date.now()): page is Shared<Page> =>
  page.share_nonce !== null && page.share_expires_at !== null && Date.parse(page.share_expires_at) > now;

const hmacKey = (secret: string): Promise<CryptoKey> =>
  crypto.subtle.importKey("raw", utf8(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

/** Domain-separated from content tokens, which are signed with the same secret. */
const message = (id: string, nonce: string) => utf8(`share-link\0${id}\0${nonce}`);

export async function shareKey(secret: string, id: string, nonce: string): Promise<string> {
  const mac = await crypto.subtle.sign("HMAC", await hmacKey(secret), message(id, nonce));
  return base64url(new Uint8Array(mac));
}

/** Compares in constant time. */
async function isKeyOf(secret: string, { id, share_nonce }: Shared<Shareable>, key: string): Promise<boolean> {
  let mac: Uint8Array<ArrayBuffer>;
  try {
    mac = fromBase64url(key);
  } catch {
    return false;
  }
  return crypto.subtle.verify("HMAC", await hmacKey(secret), mac, message(id, share_nonce));
}

export function sharePath(id: string, key: string): string {
  return `/s/${id}/${key}`;
}

// --- The owner ---

/** Opens the link of a page. One that is open stays open for longer, or `anew` puts a new one in its place. */
export async function openLink(work: Work, id: string, { anew = false } = {}): Promise<void> {
  const page = await pageToShare(work, id);
  const kept = !anew && shareActive(page) ? page.share_nonce : undefined;
  const expires_at = new Date(Date.now() + SHARE_DAYS * 864e5).toISOString();
  await setShare(work.db, id, kept ?? randomToken(), expires_at);
  const action = kept ? "share.extend" : anew ? "share.reset" : "share.enable";
  await audit(work, action, { type: "artifact", id }, { metadata: { expires_at } });
}

export async function closeLink(work: Work, id: string): Promise<void> {
  await pageToShare(work, id);
  await clearShare(work.db, id);
  await audit(work, "share.disable", { type: "artifact", id });
}

async function pageToShare({ db }: Work, id: string): Promise<ArtifactRow> {
  const page = await getArtifact(db, id);
  if (page) return page;
  throw new Refusal(404, "not_found", "404 Not Found");
}

// --- Whoever has the link ---

/** The page that a public link opens, until the link expires, is turned off or replaced, or the page is deleted. */
export async function sharedPage({ db, env }: Work, id: string, key: string): Promise<Shared<ArtifactRow>> {
  const page = await getArtifact(db, id);
  if (page && shareActive(page) && (await isKeyOf(env.CONTENT_TOKEN_SECRET, page, key))) return page;
  throw linkGone();
}

/** The same with the version that it shows, which is always the latest. */
export async function sharedVersion(
  work: Work,
  id: string,
  key: string,
): Promise<{ page: Shared<ArtifactRow>; version: VersionRow }> {
  const page = await sharedPage(work, id, key);
  const version = await getVersion(work.db, id, page.current_version);
  if (version) return { page, version };
  throw linkGone();
}

const linkGone = () =>
  new Refusal(404, "link_gone", "This link has expired or was turned off. Ask the person who sent it for a new one.");
