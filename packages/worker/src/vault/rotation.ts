import type { VaultCollectionDetail, VaultEnvelope, VaultRotate, VaultRotationPlan } from "@artifact/shared";
import { Refusal } from "../core/refusal.ts";
import type { Reader, Work } from "../core/work.ts";
import { auditCollection, checkGrants, collectionNamed, describeCollection, type Opened } from "./collections.ts";
import { type CollectionRow, isOpenedBy, membersWhoOpen, type Rewrapped, replaceKey } from "./store/collections.ts";
import { liveVersions } from "./store/secrets.ts";

/**
 * A computer that lost its access may have copied the key of the collection. So another computer makes a new key, from a
 * plan that says for whom to wrap it and which data keys to wrap with it. The values themselves stay as they are.
 */

const AGAIN = "Read the rotation plan again.";

export async function rotationPlan({ db }: Reader, collection: CollectionRow): Promise<VaultRotationPlan> {
  const [members, versions] = await Promise.all([membersWhoOpen(db, collection), liveVersions(db, collection.id)]);
  return {
    key_version: collection.key_version,
    public_key: collection.public_key,
    members,
    versions: versions.map((v) => ({ ...v, wrapped_dek: JSON.parse(v.wrapped_dek) as VaultEnvelope })),
  };
}

/**
 * Takes the new key, if it goes to those who have the present one, no more and no fewer, and no value is left behind.
 * What has changed since the plan was read is right only in a new plan.
 */
export async function rotateKey(
  work: Work,
  { collection, caller }: Opened,
  asked: VaultRotate,
): Promise<VaultCollectionDetail> {
  const next = collection.key_version + 1;
  if (asked.key_version !== next)
    throw new Refusal(
      409,
      "key_rotated",
      `The collection key is at version ${collection.key_version}; a rotation must bring version ${next}. ${AGAIN}`,
    );
  await checkGrants(work, asked.grants, caller);
  if (asked.grants.some((grant) => asked.without.includes(grant.member_id)))
    throw new Refusal(400, "bad_request", "A member that gets the new key cannot be left out of it.");
  const versions = await rewrapped(work, collection, asked.versions);
  if (!(await replaceKey(work.db, collection, asked, versions, caller.device_id, new Date().toISOString())))
    throw await outdated(work, collection, asked);
  await auditCollection(work, "vault.rotate", collection, {
    key_version: next,
    members: asked.grants.length,
    versions: versions.length,
  });
  return describeCollection(work, await collectionNamed(work, collection.name), caller);
}

/**
 * The data keys of all values that there are, as they came. One that is left out would be lost with the old key. So would
 * one that was deleted and put again since the plan was read: name and version are the same, the data key is another.
 */
async function rewrapped(
  { db }: Reader,
  collection: CollectionRow,
  given: VaultRotate["versions"],
): Promise<Rewrapped[]> {
  const place = (v: { secret: string; version: number }) => `${v.secret}@${v.version}`;
  const givenAt = new Map(given.map((v) => [place(v), v]));
  const missing: string[] = [];
  const versions: Rewrapped[] = [];
  for (const live of await liveVersions(db, collection.id)) {
    const { secret_id, version } = live;
    const now = givenAt.get(place(live));
    if (now && (now.secret_id ?? secret_id) === secret_id)
      versions.push({ secret_id, version, wrapped_dek: now.wrapped_dek });
    else missing.push(place(live));
  }
  if (missing.length)
    throw new Refusal(
      409,
      "versions_missing",
      `The rotation leaves out ${missing.length} live version(s): ${missing.slice(0, 5).join(", ")}. ${AGAIN}`,
    );
  return versions;
}

/** Why a new key was not taken although it was right a moment ago. */
async function outdated(work: Reader, before: CollectionRow, { grants, without }: VaultRotate): Promise<Refusal> {
  const now = await collectionNamed(work, before.name);
  if (now.key_version !== before.key_version)
    return new Refusal(409, "key_rotated", `Another rotation finished first. ${AGAIN}`);
  const members = grants.map((grant) => grant.member_id);
  if (!(await isOpenedBy(work.db, before, members, without)))
    return new Refusal(
      409,
      "members_changed",
      `Who can read this collection changed while the key was replaced. ${AGAIN}`,
    );
  return new Refusal(409, "versions_missing", `A value was put while the key was replaced. ${AGAIN}`);
}
