import {
  formatVaultTarget,
  leavesPlaintext,
  parseVaultTarget,
  type VaultCollectionDetail,
  type VaultCollectionSummary,
  type VaultEnvelope,
  type VaultMember,
  type VaultRotationPlan,
  type VaultSealed,
  type VaultStatusResponse,
  type VaultTarget,
  type VaultVersionResponse,
  vaultCollectionCreateSchema,
  vaultCollectionName,
  vaultDeliveryCreateSchema,
  vaultGrantCreateSchema,
  vaultMemberRegisterSchema,
  vaultOwnerSetSchema,
  vaultRotateSchema,
  vaultSecretName,
  vaultSecretPatchSchema,
  vaultSecretPutSchema,
  vaultTargetCreateSchema,
} from "@artifact/shared";
import { type Context, Hono } from "hono";
import type { z } from "zod";
import type { AppEnv } from "../core/app.ts";
import { audit } from "../core/audit.ts";
import { Refusal } from "../core/refusal.ts";
import { jsonBody } from "../core/request.ts";
import {
  addGrant,
  addTarget,
  type CollectionRow,
  collectionByName,
  createCollection,
  deleteSecret,
  deliverySummaries,
  destroyVersion,
  getGrant,
  getMember,
  getTarget,
  getVersion,
  grantedMembers,
  listCollections,
  listMembers,
  listSecrets,
  listVersions,
  liveVersions,
  type MemberRow,
  memberByDevice,
  memberView,
  ownerMember,
  ownerView,
  putVersion,
  recordDelivery,
  removeGrants,
  removeTarget,
  rotateCollection,
  secretByName,
  secretSummary,
  setOwner,
  type TargetRow,
  targetsOfCollection,
  targetsOfSecret,
  targetView,
  updateSecretLedger,
  upsertDeviceMember,
} from "./store.ts";

/**
 * The vault API (signed by a device; mounted under /api/v1/vault). The Worker checks who may read
 * what, stores wrapped keys and ciphertexts, and keeps the ledger. It never opens anything: every
 * key it holds is wrapped for a member's public key. See docs/design.md, "金庫".
 */
export const vault = new Hono<AppEnv>();

const NO_KEY = "This device has no vault key yet. Run `artifact vault key` (or `artifact vault init`) on it first.";
const NOT_READABLE = (name: string) =>
  `This device cannot open the collection "${name}". A device that can (or the owner, with the recovery key) must run \`artifact vault grant ${name} <this device>\`.`;

async function callerMember(c: Context<AppEnv>): Promise<MemberRow | null> {
  const member = await memberByDevice(c.env.DB, c.get("device").id);
  return member && member.revoked_at === null ? member : null;
}

/** The name that is in the address, if it can be one. */
function named(schema: z.ZodType<string>, name: string | undefined): string {
  const parsed = schema.safeParse(name);
  if (parsed.success) return parsed.data;
  throw new Refusal(400, "bad_request", parsed.error.issues[0]!.message);
}
const collectionName = (c: Context<AppEnv>) => named(vaultCollectionName, c.req.param("name"));
const secretName = (c: Context<AppEnv>) => named(vaultSecretName, c.req.param("secret"));

const keyRotated = (now: CollectionRow, then: string) =>
  new Refusal(
    409,
    "key_rotated",
    `The collection key is now version ${now.key_version}. Read the collection again and wrap ${then}.`,
    { key_version: now.key_version, public_key: now.public_key },
  );

async function loadCollection(c: Context<AppEnv>): Promise<CollectionRow> {
  const name = collectionName(c);
  const collection = await collectionByName(c.env.DB, name);
  if (collection) return collection;
  throw new Refusal(
    404,
    "not_found",
    `No collection is named "${name}". \`artifact vault list\` shows them; \`artifact vault create ${name}\` makes it.`,
  );
}

/** The caller, who must have a grant for the collection's current key. */
async function readableBy(
  c: Context<AppEnv>,
  collection: CollectionRow,
  member: MemberRow | null,
): Promise<{ member: MemberRow; envelope: VaultEnvelope }> {
  if (!member) throw new Refusal(403, "no_key", NO_KEY);
  const grant = await getGrant(c.env.DB, collection.id, member.id, collection.key_version);
  if (!grant) throw new Refusal(403, "no_grant", NOT_READABLE(collection.name));
  return { member, envelope: JSON.parse(grant.envelope) as VaultEnvelope };
}

async function summarize(
  c: Context<AppEnv>,
  collection: CollectionRow,
  member: MemberRow | null,
): Promise<VaultCollectionDetail> {
  const [grants, secrets, myGrant] = await Promise.all([
    grantedMembers(c.env.DB, collection),
    listSecrets(c.env.DB, collection.id),
    member ? getGrant(c.env.DB, collection.id, member.id, collection.key_version) : Promise.resolve(null),
  ]);
  return {
    name: collection.name,
    key_version: collection.key_version,
    members: grants.length,
    secrets: secrets.length,
    readable: myGrant !== null,
    created_at: collection.created_at,
    updated_at: collection.updated_at,
    public_key: collection.public_key,
    grants: grants.map(memberView),
    my_grant: myGrant ? (JSON.parse(myGrant.envelope) as VaultEnvelope) : null,
  };
}

/** Grants must name the caller and the owner (when there is one); every member must exist and be live. */
async function checkGrantTargets(
  c: Context<AppEnv>,
  grants: { member_id: string }[],
  caller: MemberRow,
): Promise<void> {
  const ids = new Set(grants.map((g) => g.member_id));
  if (!ids.has(caller.id))
    throw new Refusal(400, "bad_request", "The grants must include this device's own member id.");
  const owner = await ownerMember(c.env.DB);
  if (owner && !ids.has(owner.id))
    throw new Refusal(
      400,
      "owner_required",
      "The grants must include the owner key, so the recovery key can open the collection.",
    );
  for (const id of ids) {
    const member = await getMember(c.env.DB, id);
    if (!member || member.revoked_at !== null)
      throw new Refusal(400, "unknown_member", `"${id}" is not a vault member. \`artifact vault devices\` lists them.`);
  }
}

// ---- members and the owner key ----

vault.put("/members/me", async (c) => {
  const asked = await jsonBody(c, vaultMemberRegisterSchema);
  const { member, created, keyChanged } = await upsertDeviceMember(c.env.DB, c.get("device").id, asked.public_key);
  if (created || keyChanged)
    await audit(
      c.var.work,
      "vault.member_register",
      { type: "vault_member", id: member.id },
      { metadata: { key_changed: keyChanged } },
    );
  return c.json<VaultMember & { key_changed: boolean }>(
    { ...memberView(member), key_changed: keyChanged },
    created ? 201 : 200,
  );
});

vault.get("/members", async (c) => {
  const members = await listMembers(c.env.DB);
  return c.json<{ members: VaultMember[] }>({ members: members.map(memberView) });
});

vault.get("/owner", async (c) => {
  const owner = await ownerView(c.env.DB);
  if (!owner) throw new Refusal(404, "no_owner", "The vault has no owner key yet. Run `artifact vault init`.");
  return c.json(owner);
});

vault.put("/owner", async (c) => {
  const asked = await jsonBody(c, vaultOwnerSetSchema);
  const existing = await ownerMember(c.env.DB);
  const other = existing && existing.public_key !== asked.public_key;
  const set = other ? null : await setOwner(c.env.DB, asked.public_key, asked.wraps);
  if (!set)
    throw new Refusal(
      409,
      "owner_exists",
      "The vault already has an owner key. New wraps (a new recovery key) must be for that same key.",
    );
  const { owner, created } = set;
  await audit(
    c.var.work,
    "vault.owner_set",
    { type: "vault_member", id: owner.id },
    {
      metadata: {
        created,
        wraps: asked.wraps.map((w) => w.wrapped_by).join(","),
      },
    },
  );
  return c.json(await ownerView(c.env.DB), created ? 201 : 200);
});

// ---- collections ----

vault.post("/collections", async (c) => {
  const asked = await jsonBody(c, vaultCollectionCreateSchema);
  const caller = await callerMember(c);
  if (!caller) throw new Refusal(403, "no_key", NO_KEY);
  await checkGrantTargets(c, asked.grants, caller);
  const known = await collectionByName(c.env.DB, asked.name);
  const collection = known
    ? null
    : await createCollection(c.env.DB, {
        name: asked.name,
        publicKey: asked.public_key,
        createdBy: c.get("device").id,
        grants: asked.grants,
      });
  if (!collection) throw new Refusal(409, "exists", `A collection named "${asked.name}" already exists.`);
  await audit(
    c.var.work,
    "vault.collection_create",
    { type: "vault_collection", id: collection.id },
    {
      metadata: {
        name: collection.name,
        members: asked.grants.length,
      },
    },
  );
  return c.json<VaultCollectionDetail>(await summarize(c, collection, caller), 201);
});

vault.get("/collections", async (c) => {
  const caller = await callerMember(c);
  const rows = await listCollections(c.env.DB, caller?.id ?? null);
  return c.json<{ collections: VaultCollectionSummary[]; member_id: string | null }>({
    member_id: caller?.id ?? null,
    collections: rows.map((r) => ({
      name: r.name,
      key_version: r.key_version,
      members: r.members,
      secrets: r.secrets,
      readable: r.readable > 0,
      created_at: r.created_at,
      updated_at: r.updated_at,
    })),
  });
});

vault.get("/collections/:name", async (c) => {
  const collection = await loadCollection(c);
  return c.json<VaultCollectionDetail>(await summarize(c, collection, await callerMember(c)));
});

// ---- grants ----

vault.post("/collections/:name/grants", async (c) => {
  const collection = await loadCollection(c);
  const asked = await jsonBody(c, vaultGrantCreateSchema);
  const caller = await callerMember(c);
  if (!caller) throw new Refusal(403, "no_key", NO_KEY);
  if (asked.key_version !== collection.key_version) throw keyRotated(collection, "that key");
  const target = await getMember(c.env.DB, asked.member_id);
  if (!target || target.revoked_at !== null)
    throw new Refusal(
      400,
      "unknown_member",
      `"${asked.member_id}" is not a vault member. \`artifact vault devices\` lists them.`,
    );
  // A device may add a grant for itself without holding one (that is how recovery re-admits a
  // device: only a real collection key, opened with the recovery key, makes a grant that works).
  // Granting anyone else needs a grant of one's own.
  if (target.id !== caller.id) {
    await readableBy(c, collection, caller);
  }
  if (!(await addGrant(c.env.DB, collection, target.id, asked.envelope, c.get("device").id))) {
    throw keyRotated((await collectionByName(c.env.DB, collection.name))!, "that key");
  }
  await audit(
    c.var.work,
    "vault.grant",
    { type: "vault_collection", id: collection.id },
    {
      metadata: {
        name: collection.name,
        member: target.id,
        self: target.id === caller.id,
      },
    },
  );
  return c.json<VaultCollectionDetail>(await summarize(c, collection, caller), 201);
});

async function rotationPlan(c: Context<AppEnv>, collection: CollectionRow): Promise<VaultRotationPlan> {
  const [members, versions] = await Promise.all([
    grantedMembers(c.env.DB, collection),
    liveVersions(c.env.DB, collection.id),
  ]);
  return {
    key_version: collection.key_version,
    public_key: collection.public_key,
    members: members.map(memberView),
    versions: versions.map((v) => ({
      secret: v.secret,
      secret_id: v.secret_id,
      version: v.version,
      key_version: v.key_version,
      wrapped_dek: JSON.parse(v.wrapped_dek) as VaultEnvelope,
    })),
  };
}

vault.delete("/collections/:name/grants/:member", async (c) => {
  const collection = await loadCollection(c);
  await readableBy(c, collection, await callerMember(c));
  const target = await getMember(c.env.DB, c.req.param("member"));
  if (!target) throw new Refusal(404, "unknown_member", "No vault member has this id.");
  if (target.kind === "owner")
    throw new Refusal(
      400,
      "owner_required",
      "The owner key keeps its grant, so the recovery key can always open the collection.",
    );
  const removed = await removeGrants(c.env.DB, collection.id, target.id);
  if (removed)
    await audit(
      c.var.work,
      "vault.revoke",
      { type: "vault_collection", id: collection.id },
      { metadata: { name: collection.name, member: target.id } },
    );
  // The revoked device may have copied the collection key: the caller rotates it next.
  return c.json<{ removed: boolean; rotation: VaultRotationPlan }>({
    removed,
    rotation: await rotationPlan(c, collection),
  });
});

/** The collection key wrapped for the owner: only the owner key (opened with the recovery key) can use it. */
vault.get("/collections/:name/owner-grant", async (c) => {
  const collection = await loadCollection(c);
  const owner = await ownerMember(c.env.DB);
  const grant = owner ? await getGrant(c.env.DB, collection.id, owner.id, collection.key_version) : null;
  return c.json<{ key_version: number; grant: VaultEnvelope | null }>({
    key_version: collection.key_version,
    grant: grant ? (JSON.parse(grant.envelope) as VaultEnvelope) : null,
  });
});

vault.get("/collections/:name/rotation", async (c) => {
  const collection = await loadCollection(c);
  await readableBy(c, collection, await callerMember(c));
  return c.json<VaultRotationPlan>(await rotationPlan(c, collection));
});

vault.post("/collections/:name/rotate", async (c) => {
  const collection = await loadCollection(c);
  const caller = await callerMember(c);
  const readable = await readableBy(c, collection, caller);
  const asked = await jsonBody(c, vaultRotateSchema);
  if (asked.key_version !== collection.key_version + 1) {
    throw new Refusal(
      409,
      "key_rotated",
      `The collection key is at version ${collection.key_version}; a rotation must bring version ${collection.key_version + 1}. Read the rotation plan again.`,
    );
  }
  await checkGrantTargets(c, asked.grants, readable.member);
  // Every live version must be re-wrapped, or its value would be lost with the old key. So would one that was deleted
  // and put again since the plan was read: it has the same name and version, but another data key.
  const live = await liveVersions(c.env.DB, collection.id);
  const given = new Map(asked.versions.map((v) => [`${v.secret}\0${v.version}`, v]));
  const missing = live.filter((v) => {
    const g = given.get(`${v.secret}\0${v.version}`);
    return !g || (g.secret_id !== undefined && g.secret_id !== v.secret_id);
  });
  if (missing.length) {
    throw new Refusal(
      409,
      "versions_missing",
      `The rotation leaves out ${missing.length} live version(s): ${missing
        .slice(0, 5)
        .map((v) => `${v.secret}@${v.version}`)
        .join(", ")}. Read the rotation plan again.`,
    );
  }
  const versions = live.map((v) => ({
    secret_id: v.secret_id,
    version: v.version,
    wrapped_dek: given.get(`${v.secret}\0${v.version}`)!.wrapped_dek,
  }));
  // The new key goes to those who have the present one, no more and no fewer: a device that lost its
  // grant or got one since the plan was read is right only in a new plan. The owner key may come new.
  const owner = await ownerMember(c.env.DB);
  const keep = asked.grants.map((g) => g.member_id).filter((id) => id !== owner?.id);
  const membersChanged = async () => {
    const holding = (await grantedMembers(c.env.DB, collection)).map((m) => m.id);
    return (
      keep.some((id) => !holding.includes(id)) || holding.some((id) => !asked.grants.some((g) => g.member_id === id))
    );
  };
  const done = await rotateCollection(c.env.DB, collection, {
    keyVersion: asked.key_version,
    publicKey: asked.public_key,
    grants: asked.grants,
    keep,
    versions,
    by: c.get("device").id,
  });
  const fresh = (await collectionByName(c.env.DB, collection.name))!;
  if (!done) {
    if (fresh.key_version !== collection.key_version)
      throw new Refusal(409, "key_rotated", "Another rotation finished first. Read the rotation plan again.");
    if (await membersChanged())
      throw new Refusal(
        409,
        "members_changed",
        "Who can read this collection changed while the key was replaced. Read the rotation plan again.",
      );
    throw new Refusal(
      409,
      "versions_missing",
      "A value was put while the key was replaced. Read the rotation plan again.",
    );
  }
  await audit(
    c.var.work,
    "vault.rotate",
    { type: "vault_collection", id: collection.id },
    {
      metadata: {
        name: collection.name,
        key_version: asked.key_version,
        members: asked.grants.length,
        versions: versions.length,
      },
    },
  );
  return c.json<VaultCollectionDetail>(await summarize(c, fresh, caller));
});

// ---- secrets ----

vault.get("/collections/:name/secrets", async (c) => {
  const collection = await loadCollection(c);
  await readableBy(c, collection, await callerMember(c));
  const rows = await listSecrets(c.env.DB, collection.id);
  return c.json({ collection: collection.name, secrets: rows.map(secretSummary) });
});

/** Anyone with a device may put a value: it only needs the collection's public key. Reading needs a grant. */
vault.put("/collections/:name/secrets/:secret", async (c) => {
  const collection = await loadCollection(c);
  const name = secretName(c);
  const asked = await jsonBody(c, vaultSecretPutSchema);
  if (asked.key_version !== collection.key_version) throw keyRotated(collection, "the data key for its current key");
  const result = await putVersion(c.env.DB, {
    collectionId: collection.id,
    name,
    version: asked.version,
    description: asked.description,
    usedBy: asked.used_by,
    keyVersion: asked.key_version,
    wrappedDek: asked.wrapped_dek,
    ciphertext: asked.ciphertext,
    createdBy: c.get("device").id,
  });
  if (!result.ok && result.rotated)
    throw keyRotated((await collectionByName(c.env.DB, collection.name))!, "the data key for its current key");
  if (!result.ok) {
    throw new Refusal(
      409,
      "version_conflict",
      `"${name}" is at version ${result.current}; encrypt for version ${result.current + 1} and put again.`,
      { current_version: result.current },
    );
  }
  await audit(
    c.var.work,
    "vault.put",
    { type: "vault_secret", id: result.secret.id },
    {
      metadata: {
        collection: collection.name,
        name,
        version: asked.version,
      },
    },
  );
  return c.json(
    {
      collection: collection.name,
      name,
      version: asked.version,
      created_at: result.secret.updated_at,
    },
    201,
  );
});

vault.patch("/collections/:name/secrets/:secret", async (c) => {
  const collection = await loadCollection(c);
  const name = secretName(c);
  await readableBy(c, collection, await callerMember(c));
  const asked = await jsonBody(c, vaultSecretPatchSchema);
  const secret = await secretByName(c.env.DB, collection.id, name);
  if (!secret) throw new Refusal(404, "not_found", `"${name}" is not in "${collection.name}".`);
  await updateSecretLedger(c.env.DB, secret.id, {
    description: asked.description,
    usedBy: asked.used_by,
  });
  await audit(
    c.var.work,
    "vault.ledger",
    { type: "vault_secret", id: secret.id },
    { metadata: { collection: collection.name, name: name } },
  );
  const rows = await listSecrets(c.env.DB, collection.id);
  return c.json(secretSummary(rows.find((r) => r.id === secret.id)!));
});

vault.get("/collections/:name/secrets/:secret", async (c) => {
  const collection = await loadCollection(c);
  const name = secretName(c);
  await readableBy(c, collection, await callerMember(c));
  const secret = await secretByName(c.env.DB, collection.id, name);
  if (!secret) throw new Refusal(404, "not_found", `"${name}" is not in "${collection.name}".`);
  const rows = await listSecrets(c.env.DB, collection.id);
  return c.json({
    ...secretSummary(rows.find((r) => r.id === secret.id)!),
    collection: collection.name,
    versions: await listVersions(c.env.DB, secret.id),
  });
});

/** One version, with everything the device needs to open it. Each read goes into the audit log. */
vault.get("/collections/:name/secrets/:secret/versions/:version", async (c) => {
  const collection = await loadCollection(c);
  const name = secretName(c);
  const readable = await readableBy(c, collection, await callerMember(c));
  const secret = await secretByName(c.env.DB, collection.id, name);
  if (!secret) throw new Refusal(404, "not_found", `"${name}" is not in "${collection.name}".`);
  const wanted = c.req.param("version") === "latest" ? secret.current_version : Number(c.req.param("version"));
  if (!Number.isInteger(wanted) || wanted < 1)
    throw new Refusal(400, "bad_request", "The version is a number from 1, or `latest`.");
  const version = await getVersion(c.env.DB, secret.id, wanted);
  if (!version)
    throw new Refusal(404, "not_found", `"${name}" has no version ${wanted}; the latest is ${secret.current_version}.`);
  if (version.destroyed_at)
    throw new Refusal(410, "destroyed", `Version ${wanted} of "${name}" was destroyed on ${version.destroyed_at}.`);
  if (version.key_version !== collection.key_version) {
    throw new Refusal(
      409,
      "key_rotated",
      `Version ${wanted} is still wrapped for key version ${version.key_version}; finish the rotation (\`artifact vault rotate ${collection.name}\`).`,
    );
  }
  await audit(
    c.var.work,
    "vault.read",
    { type: "vault_secret", id: secret.id },
    {
      metadata: {
        collection: collection.name,
        name,
        version: wanted,
      },
    },
  );
  return c.json<VaultVersionResponse>({
    collection: collection.name,
    secret: name,
    version: wanted,
    key_version: version.key_version,
    wrapped_dek: JSON.parse(version.wrapped_dek) as VaultEnvelope,
    ciphertext: JSON.parse(version.ciphertext) as VaultSealed,
    grant: readable.envelope,
    collection_public_key: collection.public_key,
  });
});

vault.delete("/collections/:name/secrets/:secret/versions/:version", async (c) => {
  const collection = await loadCollection(c);
  const name = secretName(c);
  await readableBy(c, collection, await callerMember(c));
  const secret = await secretByName(c.env.DB, collection.id, name);
  if (!secret) throw new Refusal(404, "not_found", `"${name}" is not in "${collection.name}".`);
  const wanted = Number(c.req.param("version"));
  if (!Number.isInteger(wanted) || wanted < 1) throw new Refusal(400, "bad_request", "The version is a number from 1.");
  const destroyed = await destroyVersion(c.env.DB, secret.id, wanted);
  if (destroyed)
    await audit(
      c.var.work,
      "vault.destroy",
      { type: "vault_secret", id: secret.id },
      {
        metadata: {
          collection: collection.name,
          name,
          version: wanted,
        },
      },
    );
  return c.json({ destroyed, version: wanted });
});

vault.delete("/collections/:name/secrets/:secret", async (c) => {
  const collection = await loadCollection(c);
  const name = secretName(c);
  await readableBy(c, collection, await callerMember(c));
  const secret = await secretByName(c.env.DB, collection.id, name);
  if (!secret) throw new Refusal(404, "not_found", `"${name}" is not in "${collection.name}".`);
  await deleteSecret(c.env.DB, secret.id);
  await audit(
    c.var.work,
    "vault.secret_delete",
    { type: "vault_secret", id: secret.id },
    {
      metadata: {
        collection: collection.name,
        name,
        versions: secret.current_version,
      },
    },
  );
  return c.json({ deleted: true });
});

// ---- delivery: where each value goes, and what was delivered (vault push) ----

async function viewTargets(c: Context<AppEnv>, rows: TargetRow[]): Promise<VaultTarget[]> {
  const summaries = await deliverySummaries(
    c.env.DB,
    rows.map((t) => t.id),
  );
  return rows.map((t) => targetView(t, summaries.get(t.id)));
}

/** Every secret of the collection with its targets and what was delivered: what `vault status` and `vault push` read. */
vault.get("/collections/:name/status", async (c) => {
  const collection = await loadCollection(c);
  await readableBy(c, collection, await callerMember(c));
  const [secrets, targets] = await Promise.all([
    listSecrets(c.env.DB, collection.id),
    targetsOfCollection(c.env.DB, collection.id),
  ]);
  const views = await viewTargets(c, targets);
  const byId = new Map(views.map((v) => [v.id, v]));
  return c.json<VaultStatusResponse>({
    collection: collection.name,
    key_version: collection.key_version,
    secrets: secrets.map((s) => ({
      name: s.name,
      description: s.description,
      used_by: s.used_by,
      current_version: s.current_version,
      updated_at: s.updated_at,
      targets: targets.filter((t) => t.secret_id === s.id).map((t) => byId.get(t.id)!),
    })),
  });
});

vault.get("/collections/:name/secrets/:secret/targets", async (c) => {
  const collection = await loadCollection(c);
  const name = secretName(c);
  await readableBy(c, collection, await callerMember(c));
  const secret = await secretByName(c.env.DB, collection.id, name);
  if (!secret) throw new Refusal(404, "not_found", `"${name}" is not in "${collection.name}".`);
  return c.json({ targets: await viewTargets(c, await targetsOfSecret(c.env.DB, secret.id)) });
});

vault.post("/collections/:name/secrets/:secret/targets", async (c) => {
  const collection = await loadCollection(c);
  const name = secretName(c);
  await readableBy(c, collection, await callerMember(c));
  const asked = await jsonBody(c, vaultTargetCreateSchema);
  const secret = await secretByName(c.env.DB, collection.id, name);
  if (!secret) throw new Refusal(404, "not_found", `"${name}" is not in "${collection.name}". Put a value first.`);
  let spec;
  try {
    spec = parseVaultTarget(asked.address);
  } catch (e) {
    throw new Refusal(400, "bad_target", (e as Error).message);
  }
  if (leavesPlaintext(spec) && !asked.plaintext_ok) {
    throw new Refusal(
      400,
      "plaintext_required",
      "An envfile target leaves a plaintext copy on the device. Add it with --plaintext-ok if that is intended.",
    );
  }
  const { target, created } = await addTarget(c.env.DB, {
    secretId: secret.id,
    kind: spec.kind,
    address: formatVaultTarget(spec),
    plaintextOk: Boolean(asked.plaintext_ok),
    addedBy: c.get("device").id,
  });
  if (created)
    await audit(
      c.var.work,
      "vault.target_add",
      { type: "vault_secret", id: secret.id },
      {
        metadata: {
          collection: collection.name,
          name,
          kind: spec.kind,
          address: target.address,
        },
      },
    );
  return c.json<VaultTarget>((await viewTargets(c, [target]))[0]!, created ? 201 : 200);
});

async function loadTarget(
  c: Context<AppEnv>,
): Promise<{ collection: CollectionRow; secretId: string; secretName: string; target: TargetRow }> {
  const collection = await loadCollection(c);
  const name = secretName(c);
  await readableBy(c, collection, await callerMember(c));
  const secret = await secretByName(c.env.DB, collection.id, name);
  if (!secret) throw new Refusal(404, "not_found", `"${name}" is not in "${collection.name}".`);
  const target = await getTarget(c.env.DB, c.req.param("target") ?? "");
  if (!target || target.secret_id !== secret.id)
    throw new Refusal(404, "not_found", "No delivery target has this id on this secret.");
  return { collection, secretId: secret.id, secretName: name, target };
}

vault.delete("/collections/:name/secrets/:secret/targets/:target", async (c) => {
  const loaded = await loadTarget(c);
  const removed = await removeTarget(c.env.DB, loaded.target.id);
  if (removed)
    await audit(
      c.var.work,
      "vault.target_remove",
      { type: "vault_secret", id: loaded.secretId },
      {
        metadata: {
          collection: loaded.collection.name,
          name: loaded.secretName,
          address: loaded.target.address,
        },
      },
    );
  return c.json({ removed });
});

/** The device reports what it delivered (or failed to). Only versions that exist can be recorded. */
vault.post("/collections/:name/secrets/:secret/targets/:target/deliveries", async (c) => {
  const loaded = await loadTarget(c);
  const asked = await jsonBody(c, vaultDeliveryCreateSchema);
  const version = await getVersion(c.env.DB, loaded.secretId, asked.version);
  if (!version) throw new Refusal(400, "bad_request", `"${loaded.secretName}" has no version ${asked.version}.`);
  await recordDelivery(c.env.DB, {
    targetId: loaded.target.id,
    version: asked.version,
    result: asked.result,
    remoteRef: asked.remote_ref,
    verified: asked.verified,
    note: asked.note,
    deliveredBy: c.get("device").id,
  });
  await audit(
    c.var.work,
    "vault.push",
    { type: "vault_secret", id: loaded.secretId },
    {
      metadata: {
        collection: loaded.collection.name,
        name: loaded.secretName,
        kind: loaded.target.kind,
        address: loaded.target.address,
        version: asked.version,
        result: asked.result,
        verified: Boolean(asked.verified),
      },
    },
  );
  return c.json((await viewTargets(c, [loaded.target]))[0]!, 201);
});
