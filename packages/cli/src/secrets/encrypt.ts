import {
  MAX_SECRET_PLAINTEXT_BYTES,
  SECRET_INFO,
  SECRET_SHARE_INFO,
  type SecretEnvelope,
  type SecretPlaintext,
  type SecretShareEnvelope,
} from "@artifact/shared";
import { utf8 } from "../bytes.ts";
import { deriveKey, randomKey, seal, wrapTo } from "../crypto.ts";
import { ArtifactError } from "../error.ts";

/** The sender's side of the two ways to hand something over, which @artifact/shared describes. */

function encodePlaintext(plaintext: SecretPlaintext): Uint8Array {
  const data = utf8(JSON.stringify(plaintext));
  if (data.length > MAX_SECRET_PLAINTEXT_BYTES) {
    throw new ArtifactError(
      `The secret is ${data.length} bytes; at most ${MAX_SECRET_PLAINTEXT_BYTES} can be sent.`,
      "too_large",
    );
  }
  return data;
}

/** Request mode: only the browser that opened the link can read it, and only as this request. */
export async function encryptForRecipient(
  id: string,
  recipientPublicKey: string,
  plaintext: SecretPlaintext,
): Promise<SecretEnvelope> {
  return wrapTo(recipientPublicKey, `${SECRET_INFO}\0${id}`, encodePlaintext(plaintext));
}

/** Share mode: the link secret goes after the # of the recipient's link and never to the site. */
export async function encryptForLink(
  plaintext: SecretPlaintext,
): Promise<{ linkSecret: string; envelope: SecretShareEnvelope }> {
  const data = encodePlaintext(plaintext);
  const secret = randomKey();
  const envelope = await seal(await deriveKey(secret, SECRET_SHARE_INFO), SECRET_SHARE_INFO, data);
  return { linkSecret: Buffer.from(secret).toString("base64url"), envelope };
}
