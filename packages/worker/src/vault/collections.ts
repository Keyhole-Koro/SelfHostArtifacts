import {
  type VaultCollectionCreate,
  type VaultCollectionDetail,
  type VaultCollectionSummary,
  type VaultEnvelope,
  type VaultGrantCreate,
  type VaultGrantInput,
  vaultContext,
} from "@artifact/shared";
import { type AuditAction, type AuditMetadata, audit } from "../core/audit.ts";
import { fromBase64url, utf8 } from "../core/encoding.ts";
import { Refusal } from "../core/refusal.ts";
import type { Reader, Work } from "../core/work.ts";
import {
  addGrant,
  type CollectionRow,
  collectionByName,
  grantOf,
  insertCollection,
  listCollections,
  membersWhoOpen,
  removeGrants,
} from "./store/collections.ts";
import { type DeviceMember, liveMemberIds, memberById, ownerMember } from "./store/members.ts";
import { countSecrets } from "./store/secrets.ts";

/**
 * A collection has a key pair. Whoever knows the public key can put secrets into it, and to open them it takes a grant:
 * the private key, wrapped for a member. Every computer sees which collections there are and who can open them.
 */

export async function collectionNamed({ db }: Reader, name: string): Promise<CollectionRow> {
  const collection = await collectionByName(db, name);
  if (collection) return collection;
  throw new Refusal(
    404,
    "not_found",
    `No collection is named "${name}". \`artifact vault list\` shows them; \`artifact vault create ${name}\` makes it.`,
  );
}

/** A collection for a computer that can open it. Whatever takes this needs no further check of who asks. */
export interface Opened {
  collection: CollectionRow;
  caller: DeviceMember;
  /** The collection's key, wrapped for the caller. */
  grant: VaultEnvelope;
}

export async function openCollection({ db }: Reader, collection: CollectionRow, caller: DeviceMember): Promise<Opened> {
  const grant = await grantOf(db, collection, caller.id);
  if (grant) return { collection, caller, grant };
  const { name } = collection;
  throw new Refusal(
    403,
    "no_grant",
    `This device cannot open the collection "${name}". A device that can (or the owner, with the recovery key) must run \`artifact vault grant ${name} <this device>\`.`,
  );
}

export async function describeCollections(
  { db }: Reader,
  caller: DeviceMember | undefined,
): Promise<{ member_id: string | null; collections: VaultCollectionSummary[] }> {
  return { member_id: caller?.id ?? null, collections: await listCollections(db, caller?.id) };
}

export async function describeCollection(
  { db }: Reader,
  collection: CollectionRow,
  caller: DeviceMember | undefined,
): Promise<VaultCollectionDetail> {
  const [grants, secrets, grant] = await Promise.all([
    membersWhoOpen(db, collection),
    countSecrets(db, collection.id),
    caller && grantOf(db, collection, caller.id),
  ]);
  return {
    name: collection.name,
    key_version: collection.key_version,
    members: grants.length,
    secrets,
    readable: grant !== undefined,
    created_at: collection.created_at,
    updated_at: collection.updated_at,
    public_key: collection.public_key,
    grants,
    my_grant: grant ?? null,
  };
}

/** The collection's key, wrapped for the owner. It is for all to see: only who has the recovery key can use it. */
export async function ownerGrant(
  { db }: Reader,
  collection: CollectionRow,
): Promise<{ key_version: number; grant: VaultEnvelope | null }> {
  const owner = await ownerMember(db);
  const grant = owner && (await grantOf(db, collection, owner.id));
  return { key_version: collection.key_version, grant: grant ?? null };
}

/** A new key of a collection has to go to the computer that makes it, and to the owner, or a value could be lost. */
export async function checkGrants(
  work: Reader,
  grants: readonly VaultGrantInput[],
  caller: DeviceMember,
): Promise<void> {
  const ids = grants.map((grant) => grant.member_id);
  if (!ids.includes(caller.id))
    throw new Refusal(400, "bad_request", "The grants must include this device's own member id.");
  const owner = await ownerMember(work.db);
  if (owner && !ids.includes(owner.id))
    throw new Refusal(
      400,
      "owner_required",
      "The grants must include the owner key, so the recovery key can open the collection.",
    );
  await checkMembers(work, ids);
}

async function checkMembers({ db }: Reader, ids: readonly string[]): Promise<void> {
  const members = await liveMemberIds(db, ids);
  const unknown = ids.find((id) => !members.includes(id));
  if (unknown === undefined) return;
  throw new Refusal(
    400,
    "unknown_member",
    `"${unknown}" is not a vault member. \`artifact vault devices\` lists them.`,
  );
}

export async function createCollection(
  work: Work,
  caller: DeviceMember,
  { name, public_key, grants }: VaultCollectionCreate,
): Promise<VaultCollectionDetail> {
  await checkGrants(work, grants, caller);
  const key = { public_key, grants };
  if (!(await insertCollection(work.db, name, key, caller.device_id, new Date().toISOString())))
    throw new Refusal(409, "exists", `A collection named "${name}" already exists.`);
  const collection = await collectionNamed(work, name);
  await auditCollection(work, "vault.collection_create", collection, { members: grants.length });
  return describeCollection(work, collection, caller);
}

/** Whether a grant comes from somebody who has the private key of the collection. */
async function isSignedWithKey(
  { name, key_version, public_key }: CollectionRow,
  { member_id, envelope, proof }: VaultGrantCreate,
): Promise<boolean> {
  if (!proof) return false;
  const p256 = { name: "ECDSA", namedCurve: "P-256" };
  const key = await crypto.subtle.importKey("raw", fromBase64url(public_key), p256, false, ["verify"]);
  const signed = utf8(vaultContext.selfGrant(name, key_version, member_id, envelope));
  return crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, fromBase64url(proof), signed);
}

/** Lets a member open the collection. */
export async function grantAccess(
  work: Work,
  collection: CollectionRow,
  caller: DeviceMember,
  asked: VaultGrantCreate,
): Promise<VaultCollectionDetail> {
  if (asked.key_version !== collection.key_version) throw keyRotated(collection, "that key");
  await checkMembers(work, [asked.member_id]);
  // To itself a computer may give what it could not open before: that is how it gets in with the recovery key. It has to
  // show that it holds the collection's key. A grant that opens nothing would count all the same: as access to the
  // list, and in the next rotation, which wraps the new key for everybody who has a grant.
  const self = asked.member_id === caller.id;
  if (!self) await openCollection(work, collection, caller);
  else if (!(await isSignedWithKey(collection, asked)) && !(await grantOf(work.db, collection, caller.id)))
    throw new Refusal(
      403,
      "no_grant",
      `To let itself into the collection "${collection.name}", this computer has to show that it holds its key. ` +
        "Commands before 1.0 do not: update it with `npm i -g @keyhole-koro/artifacts`, and run `artifact vault recover` again.",
    );
  if (!(await addGrant(work.db, collection, asked, caller.device_id, new Date().toISOString())))
    throw keyRotated(await collectionNamed(work, collection.name), "that key");
  await auditCollection(work, "vault.grant", collection, { member: asked.member_id, self });
  return describeCollection(work, collection, caller);
}

/** False when the member had no access. The key may have been copied, so it should be replaced next (rotation.ts). */
export async function revokeAccess(work: Work, { collection }: Opened, memberId: string): Promise<boolean> {
  const member = await memberById(work.db, memberId);
  if (!member) throw new Refusal(404, "unknown_member", "No vault member has this id.");
  if (member.kind === "owner")
    throw new Refusal(
      400,
      "owner_required",
      "The owner key keeps its grant, so the recovery key can always open the collection.",
    );
  const removed = await removeGrants(work.db, collection, member.id);
  if (removed) await auditCollection(work, "vault.revoke", collection, { member: member.id });
  return removed;
}

/** What was sent is wrapped for a key that the collection has no more. `what` is to be wrapped again for this one. */
export const keyRotated = (
  { key_version, public_key }: CollectionRow,
  what: "that key" | "the data key for its current key",
): Refusal =>
  new Refusal(
    409,
    "key_rotated",
    `The collection key is now version ${key_version}. Read the collection again and wrap ${what}.`,
    { key_version, public_key },
  );

export const auditCollection = (
  work: Work,
  action: AuditAction,
  { id, name }: CollectionRow,
  metadata: AuditMetadata,
): Promise<void> => audit(work, action, { type: "vault_collection", id }, { metadata: { name, ...metadata } });
