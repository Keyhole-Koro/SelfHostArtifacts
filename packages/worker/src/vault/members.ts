import type { VaultOwner, VaultOwnerSet, VaultSealed } from "@artifact/shared";
import { audit } from "../core/audit.ts";
import { Refusal } from "../core/refusal.ts";
import type { Reader, Work } from "../core/work.ts";
import {
  type DeviceMember,
  insertDeviceMember,
  memberOfDevice,
  ownerMember,
  ownerWraps,
  replaceDeviceKey,
  setOwner,
} from "./store/members.ts";

/**
 * The members of the vault are the computers and the owner. A computer keeps its private key to itself. The owner's is
 * here, wrapped for the recovery key: with that, a new computer gets in again when all others are lost.
 */

/** The computer as a member, if it is one. */
export async function memberFor({ db }: Reader, deviceId: string): Promise<DeviceMember | undefined> {
  const member = await memberOfDevice(db, deviceId);
  return member?.revoked_at === null ? member : undefined;
}

export async function requireMember(work: Reader, deviceId: string): Promise<DeviceMember> {
  const member = await memberFor(work, deviceId);
  if (member) return member;
  throw new Refusal(
    403,
    "no_key",
    "This device has no vault key yet. Run `artifact vault key` (or `artifact vault init`) on it first.",
  );
}

/** Takes the public key of a computer. If it had another one, it opens nothing until it is given grants again. */
export async function registerKey(
  work: Work,
  deviceId: string,
  publicKey: string,
): Promise<{ member: DeviceMember; created: boolean; key_changed: boolean }> {
  const before = await memberOfDevice(work.db, deviceId);
  if (before?.public_key === publicKey && before.revoked_at === null)
    return { member: before, created: false, key_changed: false };
  const now = new Date().toISOString();
  if (before) await replaceDeviceKey(work.db, before.id, publicKey, now);
  else await insertDeviceMember(work.db, deviceId, publicKey, now);
  const member = (await memberOfDevice(work.db, deviceId))!;
  const key_changed = before !== undefined;
  await audit(work, "vault.member_register", { type: "vault_member", id: member.id }, { metadata: { key_changed } });
  return { member, created: !key_changed, key_changed };
}

export async function describeOwner({ db }: Reader): Promise<VaultOwner> {
  const owner = await ownerMember(db);
  if (!owner) throw new Refusal(404, "no_owner", "The vault has no owner key yet. Run `artifact vault init`.");
  const wraps = await ownerWraps(db, owner.id);
  return {
    member_id: owner.id,
    public_key: owner.public_key,
    wraps: wraps.map((wrap) => ({ ...wrap, envelope: JSON.parse(wrap.envelope) as VaultSealed })),
  };
}

/** Makes the owner a member, once. Later it takes further wraps of the same key, such as one for a new recovery key. */
export async function setOwnerKey(
  work: Work,
  { public_key, wraps }: VaultOwnerSet,
): Promise<{ owner: VaultOwner; created: boolean }> {
  const set = await setOwner(work.db, public_key, wraps, new Date().toISOString());
  if (!set)
    throw new Refusal(
      409,
      "owner_exists",
      "The vault already has an owner key. New wraps (a new recovery key) must be for that same key.",
    );
  const { created } = set;
  const owner = await describeOwner(work);
  const wrapped = wraps.map((wrap) => wrap.wrapped_by).join(",");
  await audit(
    work,
    "vault.owner_set",
    { type: "vault_member", id: owner.member_id },
    { metadata: { created, wraps: wrapped } },
  );
  return { owner, created };
}
