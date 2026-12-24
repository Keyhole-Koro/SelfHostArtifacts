import { describe, expect, it } from "@artifact/testing";
import type { SecretShareEnvelope } from "../src/secret.ts";
import { fingerprint, linkKey, makeKeys, openEnvelope, openShare, type RecipientKeys } from "../src/secret-crypto.ts";

// Sealed before this module was there, for keys made for this test. What is on its way to somebody while a site is
// updated, or sent by a command of an earlier version, must open.
const ID = "abcdefghjkmnpqrs";
const ITEMS = { items: [{ name: "Harbour gate", value: "0ttérs & 潮" }] };
const PUBLIC_KEY = "BDZNj67GbbFANzohWmgnIWAFOzay3pbUddkzKVvS7cS69SnCbx1IrCtlylpUpvyuJ4neNHx9hKUDabLSJRwkc_4";
const PRIVATE_KEY = {
  kty: "EC",
  crv: "P-256",
  x: "Nk2PrsZtsUA3OiFaaCchYAU7NrLeltR12TMpW9LtxLo",
  y: "9SnCbx1IrCtlylpUpvyuJ4neNHx9hKUDabLSJRwkc_4",
  d: "omFp93PhW10dD5GC35jnsgjAmC9-wwDWtPjgMafAZKk",
};
const REQUEST = {
  v: 1,
  epk: "BJhqtHmDt7sUQjyCsfZbGdSbdgWcbs8DyjEPonPn1ZwCjFNoxUtgarOhBr2GzELgWAux6FbzRkd5alHRUXdeRL4",
  iv: "4l2nyguVUgrIcIal",
  ct: "NMJ4UYsGFnLlFNMv5YAeDWdE4MjQIPQi6g44hwzD8EBkZEXXAea21QMFNNZQprKoP1G_HK0duUeeHGap27N1NyvyV-JmqXfO0Pfi",
} as const;
const LINK_SECRET = "fstRbqL1r82DZlIhOJnu2s5BWYgOdrFe96or7C7eNQ8";
const SHARE = {
  v: 1,
  epk: "BJ2EXDc_JqYlzX00b0EhLKDRyRiElhzEmDF4lV-bf_ckAnE42t78bX3vwHQkBDIQNUmLaSILFS6Rp7nINYwWBKo",
  iv: "uZw2wSpX1zjO0J8W",
  ct:
    "FB34BY2Ucw3PrD12jDCUEaRDgqZ0wOxZ_h43RUDTIioHMn63H56SCVrXueMKnSbhwCB4r-Fc0zSFZ42CytLgTVrE0LJuPsql7jcMhdTTE-L2" +
    "jDe7MA0Kvg7eB59uEk2gQ_bHk42-QQWa2l9X_mxsLsn4caLm1r6-Vm5KVb8F-2IT2dgYLViU-weee9bktNwkOFUQb0NBAhseuJU",
} as const;

async function recipient(): Promise<RecipientKeys> {
  const p256 = { name: "ECDH", namedCurve: "P-256" };
  const privateKey = await crypto.subtle.importKey("jwk", PRIVATE_KEY, p256, false, ["deriveBits"]);
  return { privateKey, publicKey: PUBLIC_KEY };
}

describe("what the recipient's browser does", () => {
  it("opens what was sealed for its key", async () => {
    expect(await openEnvelope(await recipient(), ID, REQUEST)).toEqual(ITEMS);
  });

  it("opens a share link with the part after its #", async () => {
    const inner = await openEnvelope<SecretShareEnvelope>(await recipient(), ID, SHARE);
    expect(await openShare(await linkKey(LINK_SECRET), inner)).toEqual(ITEMS);
  });

  it("opens no envelope of a kind that it does not know", async () => {
    const unknown = { ...REQUEST, v: 2 } as never;
    await expect(openEnvelope(await recipient(), ID, unknown)).rejects.toThrow("Unsupported envelope");
  });

  it("shows a public key as twelve digits", async () => {
    expect(await fingerprint(PUBLIC_KEY)).toBe("2652 7204 8070");
    expect(await fingerprint("AHM")).toBe("0033 2867 1032");
  });

  it("makes keys that cannot be taken out of the browser", async () => {
    const { privateKey, publicKey } = await makeKeys();
    expect(publicKey).toMatch(/^[A-Za-z0-9_-]{87}$/);
    for (const key of [privateKey, await linkKey(LINK_SECRET)]) {
      expect(key.extractable).toBe(false);
      await expect(crypto.subtle.exportKey("jwk", key)).rejects.toThrow();
    }
  });
});
