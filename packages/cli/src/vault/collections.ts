import {
  type VaultCollectionCreate,
  type VaultCollectionDetail,
  type VaultCollectionSummary,
  type VaultEnvelope,
  type VaultGrantCreate,
  type VaultGrantInput,
  vaultContext,
} from "@rolltop/shared";
import { type Session, session, signedJson } from "../client.ts";
import { generateKeyPair, packPrivateKey, signWith, unwrapWith, wrapTo } from "../crypto.ts";
import { CommandError } from "../error.ts";
import { type DeviceKey, deviceKey } from "./device-key.ts";
import { knownFingerprint, noteKeys } from "./known-keys.ts";
import { findDevice, ownerAsReader, requireOwner, type VaultDeviceInfo, withFingerprint } from "./members.ts";
import { checkName, collectionPath } from "./names.ts";

/**
 * A collection has a key pair of its own. Whoever may read it has a grant: the private key of the collection, wrapped
 * for their public key. The public one is enough to put a value in.
 */

/** Which key of a collection: the first is version 1, and each rotation makes the next. */
type KeyVersion = Pick<VaultCollectionDetail, "name" | "key_version">;

/** Wraps a collection's private key (as packPrivateKey gives it) for one member. */
export async function makeGrant(
  { name, key_version }: KeyVersion,
  collectionKey: Uint8Array,
  memberId: string,
  publicKey: string,
): Promise<VaultGrantInput> {
  const context = vaultContext.collectionKey(name, key_version, memberId);
  return { member_id: memberId, envelope: await wrapTo(publicKey, context, collectionKey) };
}

export function openGrant(
  { name, key_version }: KeyVersion,
  grant: VaultEnvelope,
  holder: Omit<DeviceKey, "store">,
): Promise<Uint8Array> {
  const context = vaultContext.collectionKey(name, key_version, holder.memberId);
  return unwrapWith(holder.privateKey, holder.publicKey, context, grant);
}

export function readCollection(s: Session, name: string): Promise<VaultCollectionDetail> {
  return signedJson(s, "GET", collectionPath(name));
}

/** Opens this computer's own grant. */
export async function openMyGrant(collection: KeyVersion, grant: VaultEnvelope, key: DeviceKey): Promise<Uint8Array> {
  try {
    return await openGrant(collection, grant, key);
  } catch {
    throw new CommandError(
      `This device's grant for "${collection.name}" could not be opened: it was made for another key than the one that is here. ` +
        `A new one comes from \`rolltop vault recover\` with the recovery key, or from \`rolltop vault grant ${collection.name} ${key.memberId}\` on a device that can open it.`,
      "grant_not_opened",
    );
  }
}

/** The private key of a collection, opened with this computer's grant. */
export async function openCollectionKey(detail: VaultCollectionDetail, key: DeviceKey): Promise<Uint8Array> {
  if (!detail.my_grant)
    throw new CommandError(
      `This device cannot open "${detail.name}". A device that can must run \`rolltop vault grant ${detail.name} ${key.memberId}\`.`,
      "no_grant",
    );
  return openMyGrant(detail, detail.my_grant, key);
}

export async function addGrant(
  s: Session,
  collection: KeyVersion,
  collectionKey: Uint8Array,
  memberId: string,
  publicKey: string,
): Promise<void> {
  const { member_id, envelope } = await makeGrant(collection, collectionKey, memberId, publicKey);
  const { name, key_version } = collection;
  // Without a grant of its own, as after `vault recover`, a computer shows with this that it has the key.
  const proof = await signWith(collectionKey, vaultContext.selfGrant(name, key_version, member_id, envelope));
  const grant: VaultGrantCreate = { member_id, key_version, envelope, proof };
  await signedJson(s, "POST", `${collectionPath(name)}/grants`, grant);
}

export async function vaultCollections(): Promise<{ member_id: string | null; collections: VaultCollectionSummary[] }> {
  return signedJson(session(), "GET", "/api/v1/vault/collections");
}

interface Created extends VaultCollectionDetail {
  /** The fingerprint of the owner's key, for people to compare. */
  owner_key: string;
}

/** Makes a collection that this computer and the owner can open. */
export async function vaultCreate(name: string): Promise<Created> {
  const s = session();
  const first = { name: checkName("collection", name), key_version: 1 };
  const key = await deviceKey(s);
  const owner = ownerAsReader(await requireOwner(s));
  const owner_key = await knownFingerprint(s, owner, "the owner");
  const { publicKey, privateJwk } = await generateKeyPair();
  const collectionKey = packPrivateKey(privateJwk);
  const made = await signedJson<VaultCollectionDetail>(s, "POST", "/api/v1/vault/collections", {
    name: first.name,
    public_key: publicKey,
    grants: [
      await makeGrant(first, collectionKey, key.memberId, key.publicKey),
      await makeGrant(first, collectionKey, owner.id, owner.public_key),
    ],
  } satisfies VaultCollectionCreate);
  await noteKeys(s, [owner]);
  return { ...made, owner_key };
}

interface GrantResult {
  collection: string;
  member: VaultDeviceInfo;
}

/** Lets another computer read a collection. Compare the fingerprint with `rolltop vault key` on that computer first. */
export async function vaultGrant(collectionName: string, who: string): Promise<GrantResult> {
  const s = session();
  const key = await deviceKey(s, { create: false });
  const detail = await readCollection(s, checkName("collection", collectionName));
  const member = await findDevice(s, who);
  await addGrant(s, detail, await openCollectionKey(detail, key), member.id, member.public_key);
  await noteKeys(s, [member]);
  return { collection: detail.name, member: await withFingerprint(member) };
}
