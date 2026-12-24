import {
  type VaultCollectionDetail,
  type VaultMember,
  type VaultRotationPlan,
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
import { Hono, type MiddlewareHandler } from "hono";
import type { AppEnv } from "../core/app.ts";
import { checked, jsonBody } from "../core/request.ts";
import {
  collectionNamed,
  createCollection,
  describeCollection,
  describeCollections,
  grantAccess,
  type Opened,
  openCollection,
  ownerGrant,
  revokeAccess,
} from "./collections.ts";
import { describeOwner, memberFor, registerKey, requireMember, setOwnerKey } from "./members.ts";
import { rotateKey, rotationPlan } from "./rotation.ts";
import { describeSecret, destroyValue, dropSecret, noteSecret, putValue, readVersion } from "./secrets.ts";
import type { CollectionRow } from "./store/collections.ts";
import { listMembers } from "./store/members.ts";
import { listSecrets } from "./store/secrets.ts";
import { addTarget, describeStatus, describeTargets, dropTarget, recordDelivery, targetNamed } from "./targets.ts";

/**
 * The vault, for a paired computer. At /api/v1/vault. The site keeps what it cannot open: values that are encrypted, and
 * their keys, each wrapped for the public key of whoever may have it. What it does is to say who may read and change
 * what, and to keep the ledger. The threat model is in docs/design.md, "金庫".
 */
type Env = AppEnv & { Variables: { collection: CollectionRow; secretName: string; opened: Opened } };
export const vault = new Hono<Env>();

// The steps before an answer. Each address below lists those it takes, in the order in which they are checked.

const findCollection: MiddlewareHandler<Env> = async (c, next) => {
  c.set("collection", await collectionNamed(c.var.work, checked(vaultCollectionName, c.req.param("name"))));
  await next();
};

const checkSecretName: MiddlewareHandler<Env> = async (c, next) => {
  c.set("secretName", checked(vaultSecretName, c.req.param("secret")));
  await next();
};

/** Lets only a computer on that can open the collection. */
const requireAccess: MiddlewareHandler<Env> = async (c, next) => {
  const { work, device } = c.var;
  c.set("opened", await openCollection(work, c.var.collection, await requireMember(work, device.id)));
  await next();
};

// --- Members ---

vault.put("/members/me", async (c) => {
  const { public_key } = await jsonBody(c, vaultMemberRegisterSchema);
  const { member, created, key_changed } = await registerKey(c.var.work, c.var.device.id, public_key);
  return c.json<VaultMember & { key_changed: boolean }>({ ...member, key_changed }, created ? 201 : 200);
});

vault.get("/members", async (c) => c.json<{ members: VaultMember[] }>({ members: await listMembers(c.env.DB) }));

vault.get("/owner", async (c) => c.json(await describeOwner(c.var.work)));

vault.put("/owner", async (c) => {
  const { owner, created } = await setOwnerKey(c.var.work, await jsonBody(c, vaultOwnerSetSchema));
  return c.json(owner, created ? 201 : 200);
});

// --- Collections ---

vault.post("/collections", async (c) => {
  const asked = await jsonBody(c, vaultCollectionCreateSchema);
  const caller = await requireMember(c.var.work, c.var.device.id);
  return c.json<VaultCollectionDetail>(await createCollection(c.var.work, caller, asked), 201);
});

vault.get("/collections", async (c) =>
  c.json(await describeCollections(c.var.work, await memberFor(c.var.work, c.var.device.id))),
);

vault.get("/collections/:name", findCollection, async (c) => {
  const caller = await memberFor(c.var.work, c.var.device.id);
  return c.json<VaultCollectionDetail>(await describeCollection(c.var.work, c.var.collection, caller));
});

vault.post("/collections/:name/grants", findCollection, async (c) => {
  const asked = await jsonBody(c, vaultGrantCreateSchema);
  const caller = await requireMember(c.var.work, c.var.device.id);
  return c.json<VaultCollectionDetail>(await grantAccess(c.var.work, c.var.collection, caller, asked), 201);
});

vault.delete("/collections/:name/grants/:member", findCollection, requireAccess, async (c) => {
  const removed = await revokeAccess(c.var.work, c.var.opened, c.req.param("member"));
  // Whoever lost the access may have copied the key: the caller replaces it next.
  const rotation = await rotationPlan(c.var.work, c.var.collection);
  return c.json<{ removed: boolean; rotation: VaultRotationPlan }>({ removed, rotation });
});

vault.get("/collections/:name/owner-grant", findCollection, async (c) =>
  c.json(await ownerGrant(c.var.work, c.var.collection)),
);

vault.get("/collections/:name/rotation", findCollection, requireAccess, async (c) =>
  c.json<VaultRotationPlan>(await rotationPlan(c.var.work, c.var.collection)),
);

vault.post("/collections/:name/rotate", findCollection, requireAccess, async (c) => {
  const asked = await jsonBody(c, vaultRotateSchema);
  return c.json<VaultCollectionDetail>(await rotateKey(c.var.work, c.var.opened, asked));
});

// --- Secrets ---

vault.get("/collections/:name/secrets", findCollection, requireAccess, async (c) => {
  const { id, name } = c.var.collection;
  return c.json({ collection: name, secrets: await listSecrets(c.env.DB, id) });
});

vault.put("/collections/:name/secrets/:secret", findCollection, checkSecretName, async (c) => {
  const value = await jsonBody(c, vaultSecretPutSchema);
  return c.json(await putValue(c.var.work, c.var.collection, c.var.device.id, c.var.secretName, value), 201);
});

vault.patch("/collections/:name/secrets/:secret", findCollection, checkSecretName, requireAccess, async (c) => {
  const patch = await jsonBody(c, vaultSecretPatchSchema);
  return c.json(await noteSecret(c.var.work, c.var.opened, c.var.secretName, patch));
});

vault.get("/collections/:name/secrets/:secret", findCollection, checkSecretName, requireAccess, async (c) =>
  c.json(await describeSecret(c.var.work, c.var.opened, c.var.secretName)),
);

vault.get(
  "/collections/:name/secrets/:secret/versions/:version",
  findCollection,
  checkSecretName,
  requireAccess,
  async (c) => {
    const { work, opened, secretName } = c.var;
    return c.json<VaultVersionResponse>(await readVersion(work, opened, secretName, c.req.param("version")));
  },
);

vault.delete(
  "/collections/:name/secrets/:secret/versions/:version",
  findCollection,
  checkSecretName,
  requireAccess,
  async (c) => {
    const { work, opened, secretName } = c.var;
    return c.json(await destroyValue(work, opened, secretName, c.req.param("version")));
  },
);

vault.delete("/collections/:name/secrets/:secret", findCollection, checkSecretName, requireAccess, async (c) => {
  await dropSecret(c.var.work, c.var.opened, c.var.secretName);
  return c.json({ deleted: true });
});

// --- Delivery: where each value has to be, and what is there ---

vault.get("/collections/:name/status", findCollection, requireAccess, async (c) =>
  c.json<VaultStatusResponse>(await describeStatus(c.var.work, c.var.opened)),
);

vault.get("/collections/:name/secrets/:secret/targets", findCollection, checkSecretName, requireAccess, async (c) =>
  c.json({ targets: await describeTargets(c.var.work, c.var.opened, c.var.secretName) }),
);

vault.post("/collections/:name/secrets/:secret/targets", findCollection, checkSecretName, requireAccess, async (c) => {
  const asked = await jsonBody(c, vaultTargetCreateSchema);
  const { target, created } = await addTarget(c.var.work, c.var.opened, c.var.secretName, asked);
  return c.json<VaultTarget>(target, created ? 201 : 200);
});

vault.delete(
  "/collections/:name/secrets/:secret/targets/:target",
  findCollection,
  checkSecretName,
  requireAccess,
  async (c) => {
    const { work, opened, secretName } = c.var;
    const target = await targetNamed(work, opened, secretName, c.req.param("target"));
    return c.json({ removed: await dropTarget(work, opened, target) });
  },
);

vault.post(
  "/collections/:name/secrets/:secret/targets/:target/deliveries",
  findCollection,
  checkSecretName,
  requireAccess,
  async (c) => {
    const { work, opened, secretName } = c.var;
    const target = await targetNamed(work, opened, secretName, c.req.param("target"));
    const delivery = await jsonBody(c, vaultDeliveryCreateSchema);
    return c.json<VaultTarget>(await recordDelivery(work, opened, target, delivery), 201);
  },
);
