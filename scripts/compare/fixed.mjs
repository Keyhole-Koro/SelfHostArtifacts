// A clock that stands still and chance that always falls the same way, so that the same code gives the same answers.
// A session imports this before the site, and node loads it before a command (--import).

import crypto, { createECDH, createHash, createPrivateKey, createPublicKey, webcrypto } from "node:crypto";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";

/** What time it is, in milliseconds. It moves only when a session moves it, or a command waits. */
export const clock = { now: Number(process.env.COMPARE_NOW ?? Date.parse("2027-03-01T09:00:00Z")) };

const RealDate = Date;
// biome-ignore lint/suspicious/noShadowRestrictedNames: it takes the place of the real one, with its name
globalThis.Date = class Date extends RealDate {
  constructor(...given) {
    super(...(given.length ? given : [clock.now]));
  }
  static now() {
    return clock.now;
  }
};

let seed = process.env.COMPARE_SEED ?? "";
let drawn = {};

/** From here on chance falls as it always does after this word. */
export function shuffle(word) {
  seed = word;
  drawn = {};
}

/** Bytes that look like chance. Each length has its own, so that one id more does not change every key after it. */
function randomBytes(length) {
  drawn[length] = (drawn[length] ?? 0) + 1;
  const parts = Array.from({ length: Math.ceil(length / 32) }, (_, part) =>
    createHash("sha256").update(`${seed} ${length} ${drawn[length]} ${part}`).digest(),
  );
  return Buffer.concat(parts).subarray(0, length);
}

webcrypto.getRandomValues = (array) => {
  new Uint8Array(array.buffer, array.byteOffset, array.byteLength).set(randomBytes(array.byteLength));
  return array;
};

/** Every key pair that is made is one on the curve P-256. */
webcrypto.subtle.generateKey = async ({ name, namedCurve }, extractable, usages) => {
  if (namedCurve !== "P-256") throw new Error(`fixed.mjs makes no keys for ${name} ${namedCurve}`);
  const pair = createECDH("prime256v1");
  const d = randomBytes(32);
  pair.setPrivateKey(d);
  const point = pair.getPublicKey();
  const [x, y] = [point.subarray(1, 33), point.subarray(33)].map((part) => part.toString("base64url"));
  const read = (jwk, exportable, allowed) =>
    webcrypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", ...jwk }, { name, namedCurve }, exportable, allowed);
  return {
    publicKey: await read(
      { x, y },
      true,
      usages.filter((usage) => usage === "verify"),
    ),
    privateKey: await read(
      { x, y, d: d.toString("base64url") },
      extractable,
      usages.filter((usage) => usage !== "verify"),
    ),
  };
};

crypto.randomBytes = randomBytes;
crypto.generateKeyPairSync = (type) => {
  if (type !== "ed25519") throw new Error(`fixed.mjs makes no ${type} keys`);
  const der = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), randomBytes(32)]);
  const privateKey = createPrivateKey({ key: der, format: "der", type: "pkcs8" });
  return { privateKey, publicKey: createPublicKey(privateKey) };
};
os.hostname = () => "harbor-laptop";
syncBuiltinESMExports();
