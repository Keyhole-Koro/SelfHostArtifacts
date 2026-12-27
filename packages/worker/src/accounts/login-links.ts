import type { Device, SessionKind, Viewer } from "../core/app.ts";
import { audit } from "../core/audit.ts";
import { randomToken, sha256Hex } from "../core/encoding.ts";
import { safeNext } from "../core/internal-path.ts";
import { Refusal } from "../core/refusal.ts";
import type { Work } from "../core/work.ts";
import { signedOut } from "./session.ts";
import {
  type Asking,
  deviceById,
  getUser,
  insertLoginLink,
  type LinkForPerson,
  linkWithPerson,
  type PasskeyRow,
  revokeDevice,
  useLoginLink,
} from "./store.ts";
import { makeOwner } from "./users.ts";

/**
 * Links that sign a browser in, once and within two minutes: from a computer that is paired (`rolltop open`), and for a
 * phone, from a browser that is signed in. A passkey that was used at a former address of the site makes one too, for the
 * same browser: that is how it gets to the present one signed in.
 */

export const LOGIN_LINK_SECONDS = 120;

/** The link with this token. */
export const signInLink = ({ config }: Pick<Work, "config">, token: string): string =>
  `${config.origin}/auth/link/${token}`;

/** Makes a link, and returns its token. The site keeps only a hash of that. */
async function createLink(
  work: Work,
  by: Asking,
  user_id: string,
  next: string,
  session_kind: SessionKind,
): Promise<string> {
  const token = randomToken();
  const expires_at = new Date(Date.now() + LOGIN_LINK_SECONDS * 1000).toISOString();
  const link = { token_hash: await sha256Hex(token), user_id, next, expires_at, session_kind };
  if (!(await insertLoginLink(work.db, link, by))) throw signedOut();
  return token;
}

/** Makes the link that signs a phone in as whoever is signed in here. Returns its token. */
export async function linkForPhone(work: Work, { userId, sessionId }: Viewer): Promise<string> {
  const token = await createLink(work, { sessionId }, userId, "/account#passkeys", "full");
  await audit(work, "auth.phone_link_create", { type: "user", id: userId });
  return token;
}

/** Leads from a former address of the site, where somebody has used a passkey, to the present one. */
export async function linkToPresent(work: Work, { id, user_id }: PasskeyRow, next: string): Promise<string> {
  const token = await createLink(work, { passkeyId: id }, user_id, next, "full");
  const { host, origins } = work.config;
  await audit(work, "auth.passkey_link_create", { type: "user", id: user_id }, { metadata: { host } });
  return `${origins[0]}/auth/link/${token}`;
}

/** Signs in as whoever approved the computer, but only to look: its key is no passkey. */
export async function linkForDevice(work: Work, device: Device, next: string | undefined): Promise<string> {
  const userId = await approverOf(work, device);
  if (!userId) {
    // Removing somebody revokes their computers, so there should be none like this. If there is, it ends here.
    await revokeDevice(work.db, device.id, new Date().toISOString());
    throw new Refusal(
      403,
      "device_owner_missing",
      device.userId
        ? "The person who approved this device no longer exists. Pair it again."
        : "This device is not associated with an account. Pair it again.",
    );
  }
  const token = await createLink(work, { deviceId: device.id }, userId, safeNext(next, work.config.origin), "device");
  await audit(work, "auth.device_link_create", { type: "user", id: userId });
  return signInLink(work, token);
}

/**
 * Who approved a computer. One from before there were accounts, which nobody approved, makes the first owner. It is
 * never given to an owner that there is: it may have belonged to somebody who was removed.
 */
async function approverOf(work: Work, { id, userId }: Device): Promise<string | undefined> {
  if (userId) return (await getUser(work.db, userId))?.id;
  await makeOwner(work, id);
  return (await deviceById(work.db, id))?.user_id ?? undefined;
}

/** Whom a link would sign in, and where it goes on. Undefined when it does not work, or not any more. */
export async function linkBehind({ db }: Work, token: string): Promise<LinkForPerson | undefined> {
  return linkWithPerson(db, await sha256Hex(token), new Date().toISOString());
}

/** Uses the link up. False when somebody else did a moment ago. */
export const useLink = async ({ db }: Work, { token_hash }: LinkForPerson): Promise<boolean> =>
  useLoginLink(db, token_hash, new Date().toISOString());
