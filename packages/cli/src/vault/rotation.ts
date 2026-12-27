import { type VaultCollectionDetail, type VaultRotate, type VaultRotationPlan, vaultContext } from "@rolltop/shared";
import { session, signedJson } from "../client.ts";
import { generateKeyPair, packPrivateKey, unpackPrivateKey, unwrapWith, wrapTo } from "../crypto.ts";
import { CommandError } from "../error.ts";
import { makeGrant, openCollectionKey, readCollection } from "./collections.ts";
import { deviceKey } from "./device-key.ts";
import { type KeyHolder, knownFingerprint, noteKeys } from "./known-keys.ts";
import { findDevice, ownerAsReader, readerNames, requireOwner } from "./members.ts";
import { checkName, collectionPath } from "./names.ts";

interface RotateResult {
  collection: string;
  key_version: number;
  members: number;
  /** Who can read it now, by name and with the fingerprint of their key, so that the owner sees who should not. */
  readers: string[];
  versions: number;
}

/** What the site answers when the collection changed after the rotation was planned. Nothing was written then. */
const CHANGED_MEANWHILE = new Set(["key_rotated", "versions_missing", "members_changed"]);

/** Replaces the key of a collection: whoever may read it gets the new one, and every value stays as it is. */
export async function vaultRotate(collectionName: string, without?: string): Promise<RotateResult> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await rotateOnce(collectionName, without);
    } catch (e) {
      // Someone put a value, or changed who can read, in between: plan again from the new state.
      if (e instanceof CommandError && CHANGED_MEANWHILE.has(e.code) && attempt < 3) continue;
      throw e;
    }
  }
}

async function rotateOnce(collectionName: string, without?: string): Promise<RotateResult> {
  const s = session();
  const key = await deviceKey(s, { create: false });
  const name = checkName("collection", collectionName);
  const detail = await readCollection(s, name);
  const plan = await signedJson<VaultRotationPlan>(s, "GET", `${collectionPath(name)}/rotation`);
  // Another rotation came between the two answers: this device's grant in the first opens the key before the one in the plan.
  if (plan.key_version !== detail.key_version)
    throw new CommandError(
      `The key of ${name} was replaced by another computer at the same moment. Run it again.`,
      "key_rotated",
    );
  const oldKey = await unpackPrivateKey(await openCollectionKey(detail, key));
  const next = { name, key_version: plan.key_version + 1 };
  const { publicKey, privateJwk } = await generateKeyPair();
  const collectionKey = packPrivateKey(privateJwk);

  const owner = ownerAsReader(await requireOwner(s));
  // The owner is in it also when the plan does not know one yet, and this computer with the key that it really has.
  const members = new Map<string, KeyHolder>(plan.members.map((m) => [m.id, m]));
  members.set(owner.id, owner);
  members.set(key.memberId, { id: key.memberId, kind: "device", device_name: null, public_key: key.publicKey });
  // It may have let itself in again since its grant was taken away: it still has the key that is replaced now.
  if (without) members.delete(without);
  const readers = [...members.values()];
  const names = readerNames(readers, key.memberId);
  for (const [n, reader] of readers.entries())
    if (reader.id !== key.memberId) names[n] += ` (${await knownFingerprint(s, reader, names[n]!)})`;
  const grants = [];
  for (const { id, public_key } of readers) grants.push(await makeGrant(next, collectionKey, id, public_key));

  const versions = [];
  for (const { secret, secret_id, version, wrapped_dek } of plan.versions) {
    const context = vaultContext.dataKey(name, secret, version);
    const dataKey = await unwrapWith(oldKey, plan.public_key, context, wrapped_dek);
    versions.push({ secret, secret_id, version, wrapped_dek: await wrapTo(publicKey, context, dataKey) });
  }
  const rotated = await signedJson<VaultCollectionDetail>(s, "POST", `${collectionPath(name)}/rotate`, {
    key_version: next.key_version,
    public_key: publicKey,
    grants,
    versions,
    without: without ? [without] : [],
  } satisfies VaultRotate);
  await noteKeys(
    s,
    readers.filter(({ id }) => id !== key.memberId),
  );
  return {
    collection: name,
    key_version: rotated.key_version,
    members: readers.length,
    readers: names,
    versions: versions.length,
  };
}

interface RevokeResult extends RotateResult {
  removed: boolean;
  member: string;
}

/** Takes a device's grant away and rotates the key, since that device may have copied the old one. */
export async function vaultRevoke(collectionName: string, who: string): Promise<RevokeResult> {
  const s = session();
  const name = checkName("collection", collectionName);
  const { id } = await findDevice(s, who);
  const grant = `${collectionPath(name)}/grants/${encodeURIComponent(id)}`;
  const { removed } = await signedJson<{ removed: boolean }>(s, "DELETE", grant);
  try {
    return { ...(await vaultRotate(name, id)), removed, member: id };
  } catch (e) {
    throw new CommandError(
      `The grant of ${who} for "${name}" is taken away, but the key of the collection, which that device may have copied, is not replaced yet: ` +
        `${(e as Error).message} Run \`rolltop vault revoke ${name} ${id}\` again.`,
      "not_rotated",
    );
  }
}
