import {
  type VaultCollectionDetail,
  type VaultEnvelope,
  type VaultOwner,
  type VaultOwnerSet,
  vaultContext,
} from "@rolltop/shared";
import { fromUtf8 } from "../bytes.ts";
import { session, signedJson } from "../client.ts";
import {
  deriveKey,
  generateKeyPair,
  importPrivateKey,
  open,
  packPrivateKey,
  parsePrivateJwk,
  publicKeyOfJwk,
  seal,
} from "../crypto.ts";
import { CommandError } from "../error.ts";
import { addGrant, openCollectionKey, openGrant, readCollection, vaultCollections } from "./collections.ts";
import { type DeviceKey, type DeviceKeyInfo, deviceKey, keyInfo } from "./device-key.ts";
import { noteKeys } from "./known-keys.ts";
import { findOwner, ownerAsReader, requireOwner } from "./members.ts";
import { collectionPath } from "./names.ts";
import { newRecoveryKey, parseRecoveryKey } from "./recovery-key.ts";

/**
 * The owner has a grant for every collection. The owner key is kept nowhere but on the site, sealed under the recovery
 * key, which only a person has: with it, a new computer gets into every collection when all others are lost.
 */

/** What the sealed owner key is bound to, in the key derivation and as additional data. */
const SEALED_OWNER_KEY = vaultContext.ownerKey("recovery");

interface InitResult {
  device: DeviceKeyInfo;
  /** Set only when the owner key was made now. It is shown this once and stored nowhere. */
  recovery_key?: string;
  owner_existed: boolean;
}

/** First-time setup: this computer's key, and the owner key with a new recovery key. */
export async function vaultInit(): Promise<InitResult> {
  const s = session();
  const device = await keyInfo(s, await deviceKey(s));
  if (await findOwner(s)) return { device, owner_existed: true };
  const { publicKey, privateJwk } = await generateKeyPair();
  const recovery = newRecoveryKey();
  const key = await deriveKey(recovery.bytes, SEALED_OWNER_KEY);
  const owner = await signedJson<VaultOwner>(s, "PUT", "/api/v1/vault/owner", {
    public_key: publicKey,
    wraps: [{ wrapped_by: "recovery", envelope: await seal(key, SEALED_OWNER_KEY, packPrivateKey(privateJwk)) }],
  } satisfies VaultOwnerSet);
  // Whatever comes of the note, the recovery key has to be shown: it is nowhere else.
  await noteKeys(s, [ownerAsReader({ ...owner, public_key: publicKey })]).catch(() => undefined);
  return { device, recovery_key: recovery.text, owner_existed: false };
}

async function openOwnerKey(owner: VaultOwner, recoveryKey: string): Promise<Omit<DeviceKey, "store">> {
  const wrap = owner.wraps.find((w) => w.wrapped_by === "recovery");
  if (!wrap) throw new CommandError("The owner key has no recovery wrap.", "no_recovery");
  const key = await deriveKey(parseRecoveryKey(recoveryKey), SEALED_OWNER_KEY);
  let opened: Uint8Array;
  try {
    opened = await open(key, SEALED_OWNER_KEY, wrap.envelope);
  } catch {
    throw new CommandError(
      "The recovery key does not open the owner key. Check the characters (0 and O, 1 and l are the same).",
      "bad_recovery_key",
    );
  }
  // The public key is that of the private one, whatever the site says.
  const jwk = parsePrivateJwk(fromUtf8(opened));
  return { memberId: owner.member_id, publicKey: publicKeyOfJwk(jwk), privateKey: await importPrivateKey(jwk) };
}

interface RecoverResult {
  device: DeviceKeyInfo;
  collections: string[];
}

/** Whether this computer's grant opens the collection. The site knows only that there is one. */
const opens = (detail: VaultCollectionDetail, key: DeviceKey): Promise<boolean> =>
  openCollectionKey(detail, key).then(
    () => true,
    () => false,
  );

/** Gives this computer a grant for every collection that it cannot open yet. */
export async function vaultRecover(recoveryKey: string): Promise<RecoverResult> {
  const s = session();
  const key = await deviceKey(s);
  const owner = await requireOwner(s);
  const holder = await openOwnerKey(owner, recoveryKey);
  await noteKeys(s, [ownerAsReader({ ...owner, public_key: holder.publicKey })]);
  const granted: string[] = [];
  for (const { name } of (await vaultCollections()).collections) {
    const detail = await readCollection(s, name);
    if (await opens(detail, key)) continue;
    const path = `${collectionPath(name)}/owner-grant`;
    const { grant } = await signedJson<{ grant: VaultEnvelope | null }>(s, "GET", path);
    if (!grant) continue;
    await addGrant(s, detail, await openGrant(detail, grant, holder), key.memberId, key.publicKey);
    granted.push(name);
  }
  return { device: await keyInfo(s, key), collections: granted };
}
