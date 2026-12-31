import {
  type AuthenticationResponseJSON,
  generateAuthenticationOptions,
  generateRegistrationOptions,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { z } from "zod";
import type { Viewer } from "../core/app.ts";
import { audit } from "../core/audit.ts";
import { base64url, fromBase64url, utf8 } from "../core/encoding.ts";
import { atOrigin, isFormer, rpIdsOf } from "../core/env.ts";
import { Refusal } from "../core/refusal.ts";
import type { Work } from "../core/work.ts";
import type { Ceremony } from "./ceremony.ts";
import { signedOut } from "./session.ts";
import {
  deletePasskey,
  insertPasskey,
  isFirstTime,
  listPasskeys,
  markPasskeyUsed,
  type NewPasskey,
  type PasskeyRow,
  passkeyById,
} from "./store.ts";

/** Passkeys (WebAuthn): making one, signing in with one. What a browser is asked in between is in ceremony.ts. */

/** What a browser sends of a passkey, which is found by its id. All the rest is for the library that verifies it. */
const answerOf = <Answer extends { id: string }>() =>
  z.object({ response: z.custom<Answer>((value) => typeof (value as Partial<Answer> | null)?.id === "string") });
export const registrationSchema = answerOf<RegistrationResponseJSON>();
export const authenticationSchema = answerOf<AuthenticationResponseJSON>();
export const NOT_VERIFIED = "The passkey could not be verified.";

const credentialOf = ({ id, transports }: PasskeyRow) => ({
  id,
  transports: transports ? (JSON.parse(transports) as string[]) : undefined,
});

/** Why an answer is not right is for the log. The browser is only told that it is not. */
const logged =
  (what: string) =>
  (reason: unknown): undefined =>
    void console.warn(what, String(reason));

/**
 * For navigator.credentials.create(). A device that has one for a former host of the site may well make one for this one,
 * so those are not named to it. Of a passkey whose host is not known it is supposed that it is a former one.
 */
export async function registrationOptions(
  { db, config }: Work,
  user: { id: string; name: string },
): Promise<PublicKeyCredentialCreationOptionsJSON> {
  const hasMoved = config.signInOrigins.length > 1;
  const known = (await listPasskeys(db, user.id)).filter(({ rp_id }) => !hasMoved || rp_id === config.rpId);
  return generateRegistrationOptions({
    rpName: "CoDesk",
    rpID: config.rpId,
    userName: user.name,
    userDisplayName: user.name,
    userID: utf8(user.id),
    attestationType: "none",
    excludeCredentials: known.map(credentialOf),
    // Discoverable, so signing in needs no user name.
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
}

/** The passkey that a browser made for this user, if it is an answer to the challenge. */
export async function verifyRegistration(
  { config, request }: Work,
  { challenge, userId }: { challenge: string; userId: string },
  response: RegistrationResponseJSON,
): Promise<NewPasskey> {
  const answer = await verifyRegistrationResponse({
    response,
    expectedChallenge: challenge,
    expectedOrigin: config.origin,
    expectedRPID: config.rpId,
    requireUserVerification: true,
  }).catch(logged("passkey.register_failed"));
  if (!answer?.verified) throw new Refusal(400, "bad_passkey", NOT_VERIFIED);
  const { id, publicKey, counter, transports } = answer.registrationInfo.credential;
  return {
    id,
    user_id: userId,
    public_key: base64url(publicKey),
    counter,
    transports: transports ? JSON.stringify(transports) : null,
    label: passkeyLabel(request.userAgent ?? ""),
    created_at: new Date().toISOString(),
    rp_id: config.rpId,
  };
}

/**
 * For navigator.credentials.get(): a browser can be asked for the passkeys of one host at a time. `host`, with its port,
 * is that of the site itself, or one at which it was before, unless that is where it is asked.
 */
export async function authenticationOptions(
  { config }: Work,
  host?: string,
): Promise<PublicKeyCredentialRequestOptionsJSON> {
  const of = [config.origin, ...(isFormer(config) ? [] : config.signInOrigins)].find(
    (one) => new URL(one).host === host,
  );
  if (host !== undefined && !of) throw new Refusal(400, "unknown_host", "This site has no such address.");
  return generateAuthenticationOptions({
    rpID: atOrigin(config, of ?? config.origin).rpId,
    userVerification: "required",
  });
}

/**
 * The passkey that signed the challenge, if it is one of ours. The page that asked was always one of the host where this
 * is asked. What is signed says for which host the passkey is: here those of the former hosts sign in too, and there
 * only their own do, so that a former host can do nothing with a passkey of this one.
 */
export async function verifyAuthentication(
  { db, config }: Work,
  { challenge, exp }: Ceremony,
  response: AuthenticationResponseJSON,
): Promise<PasskeyRow> {
  const notOurs = () => new Refusal(403, "unknown_passkey", "This passkey is not registered here, or it was removed.");
  const passkey = await passkeyById(db, response.id);
  if (!passkey) throw notOurs();
  const answer = await verifyAuthenticationResponse({
    response,
    expectedChallenge: challenge,
    expectedOrigin: config.origin,
    expectedRPID: rpIdsOf(config),
    credential: {
      ...credentialOf(passkey),
      publicKey: fromBase64url(passkey.public_key),
      counter: passkey.counter,
    },
    requireUserVerification: true,
  }).catch(logged("passkey.login_failed"));
  if (!answer?.verified) throw notOurs();
  // Whoever has a copy of the cookie could send the answer again. The counter does not help: a passkey in a password
  // manager always says 0.
  if (!(await isFirstTime(db, `passkey:${challenge}`, new Date(exp * 1000).toISOString())))
    throw new Refusal(409, "answered", "This sign-in was used already. Try again.");
  const { newCounter: counter, rpID: rp_id } = answer.authenticationInfo;
  await markPasskeyUsed(db, { id: passkey.id, counter, rp_id }, new Date().toISOString());
  return { ...passkey, counter, rp_id };
}

/** Adds one to those of somebody who is signed in. */
export async function addPasskey(work: Work, viewer: Viewer, passkey: NewPasskey): Promise<void> {
  if (!(await insertPasskey(work.db, viewer, passkey))) {
    if (!(await passkeyById(work.db, passkey.id))) throw signedOut();
    throw new Refusal(409, "passkey_exists", "This passkey is registered already.");
  }
  const { user_id, label } = passkey;
  await audit(work, "passkey.add", { type: "user", id: user_id }, { metadata: { label } });
}

/** Removes one, and ends the sessions in all other browsers: one of them may have come in with it. */
export async function removePasskey(work: Work, viewer: Viewer, id: string): Promise<void> {
  if (await deletePasskey(work.db, viewer, id, rpIdsOf(work.config))) {
    const metadata = { otherSessionsRevoked: true };
    await audit(work, "passkey.remove", { type: "user", id: viewer.userId }, { metadata });
    return;
  }
  // It was not there any more, which is as well, or nothing else would let them in.
  const left = await listPasskeys(work.db, viewer.userId);
  if (left.length <= 1 || left.some((passkey) => passkey.id === id))
    throw new Refusal(400, "last_passkey", "Add another passkey before removing your last one.");
}

/** What each says in its user agent. The first that fits counts: an iPhone says Mac OS X as well, and Edge says Chrome. */
const SYSTEMS: [RegExp, string][] = [
  [/iPhone|iPad/, "iPhone / iPad"],
  [/Android/, "Android"],
  [/Mac OS X/, "Mac"],
  [/Windows/, "Windows"],
  [/Linux/, "Linux"],
];
const BROWSERS: [RegExp, string][] = [
  [/Edg\//, "Edge"],
  [/Firefox\//, "Firefox"],
  [/Chrome\//, "Chrome"],
  [/Safari\//, "Safari"],
];

/** Names a passkey after the browser that made it. */
export function passkeyLabel(userAgent: string): string {
  const oneOf = (names: [RegExp, string][]) => names.find(([mark]) => mark.test(userAgent))?.[1];
  const system = oneOf(SYSTEMS) ?? "Device";
  const browser = oneOf(BROWSERS);
  return browser ? `${system} · ${browser}` : system;
}

/**
 * Who keeps the passkeys that a browser makes, as far as its label tells. Those of Apple and Google are on all devices of a
 * person: what an iPhone has made, Safari finds on an iPad too, which says that it is a Mac.
 */
function keeperOf(label: string): string {
  const [system = label, browser] = label.split(" · ");
  if (browser === "Chrome" || system === "Android") return "Google";
  return system === "Mac" || system === "iPhone / iPad" ? "Apple" : system;
}

/** How likely the one browser has what the other has made, by their labels: the more, the likelier. */
export const likeness = (one: string, other: string): number =>
  one === other ? 2 : keeperOf(one) === keeperOf(other) ? 1 : 0;
