import { randomKey } from "../crypto.ts";
import { ArtifactError } from "../error.ts";

/**
 * The recovery key as a person keeps it, on paper or in a password manager: 32 random bytes in 13 groups of 4 characters.
 * Crockford's base32 has no I, L, O and U, so it can be read aloud, and what is easily misread is still understood.
 */
const DIGITS = "0123456789abcdefghjkmnpqrstvwxyz";
const LENGTH = 52; // 256 bits, and 4 more that are zero

export function newRecoveryKey(): { bytes: Uint8Array; text: string } {
  const bytes = randomKey();
  let left = BigInt(`0x${Buffer.from(bytes).toString("hex")}`) << 4n;
  let text = "";
  for (let i = 0; i < LENGTH; i++) {
    text = DIGITS[Number(left & 31n)] + text;
    left >>= 5n;
  }
  return { bytes, text: text.match(/.{4}/g)!.join("-") };
}

export function parseRecoveryKey(text: string): Uint8Array {
  const digits = [...text.toLowerCase().replace(/[\s-]/g, "").replace(/[il]/g, "1").replace(/o/g, "0")];
  const unknown = digits.find((digit) => !DIGITS.includes(digit));
  if (unknown)
    throw new ArtifactError(
      `The recovery key has a character that is not part of it: "${unknown}".`,
      "bad_recovery_key",
    );
  if (digits.length !== LENGTH)
    throw new ArtifactError(
      `The recovery key should have ${LENGTH} characters without the dashes.`,
      "bad_recovery_key",
    );
  const bits = digits.reduce((sum, digit) => (sum << 5n) | BigInt(DIGITS.indexOf(digit)), 0n);
  return new Uint8Array(Buffer.from((bits >> 4n).toString(16).padStart(64, "0"), "hex"));
}
