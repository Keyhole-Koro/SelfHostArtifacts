/** What the site takes about the vault. */
import { z } from "zod";
import { envelopeSchema, publicKeySchema, sealedSchema } from "./envelope.ts";
import {
  MAX_VAULT_DESCRIPTION,
  MAX_VAULT_NAME,
  MAX_VAULT_USED_BY,
  MAX_VAULT_VALUE_BYTES,
  VAULT_NAME,
} from "./vault.ts";
import { MAX_VAULT_TARGET_ADDRESS } from "./vault-push.ts";

/** A wrapped key is a JWK of a P-256 private key (about 200 bytes) or a 32-byte data key. */
const MAX_WRAPPED_KEY_BYTES = 512;

export const vaultEnvelopeSchema = envelopeSchema(MAX_WRAPPED_KEY_BYTES, "the wrapped key is too large");
export const vaultSealedSchema = sealedSchema(
  MAX_VAULT_VALUE_BYTES,
  `a value is at most ${MAX_VAULT_VALUE_BYTES} bytes`,
);

const nameSchema = (what: string) =>
  z.string().regex(VAULT_NAME, `${what} names use letters, digits, - _ . and are at most ${MAX_VAULT_NAME} characters`);
export const vaultCollectionName = nameSchema("Collection");
export const vaultSecretName = nameSchema("Secret");

/** `recovery`, or `passkey:<credential id>` once passkeys can open the owner key. */
export const vaultWrappedBySchema = z.string().regex(/^(recovery|passkey:[A-Za-z0-9_-]{1,200})$/);

/** PUT /api/v1/vault/members/me — this device's encryption public key. */
export const vaultMemberRegisterSchema = z.object({ public_key: publicKeySchema });

/** PUT /api/v1/vault/owner — the owner key, made once by `artifact vault init`. */
export const vaultOwnerSetSchema = z.object({
  public_key: publicKeySchema,
  wraps: z
    .array(z.object({ wrapped_by: vaultWrappedBySchema, envelope: vaultSealedSchema }))
    .min(1)
    .max(10),
});
export type VaultOwnerSet = z.infer<typeof vaultOwnerSetSchema>;

export const vaultGrantInputSchema = z.object({
  member_id: z.string().min(1).max(64),
  envelope: vaultEnvelopeSchema,
});
export type VaultGrantInput = z.infer<typeof vaultGrantInputSchema>;

/** POST /api/v1/vault/collections */
export const vaultCollectionCreateSchema = z.object({
  name: vaultCollectionName,
  public_key: publicKeySchema,
  /** The collection key wrapped for the creating device and for the owner, at least. */
  grants: z.array(vaultGrantInputSchema).min(1).max(100),
});
export type VaultCollectionCreate = z.infer<typeof vaultCollectionCreateSchema>;

/** POST /api/v1/vault/collections/:name/grants */
export const vaultGrantCreateSchema = vaultGrantInputSchema.extend({
  key_version: z.number().int().min(1),
  /** ECDSA (P-256, SHA-256) over vaultContext.selfGrant, by the collection's private key: only who has it lets itself in. */
  proof: z
    .string()
    .regex(/^[A-Za-z0-9_-]{86}$/, "proof must be a P-256 signature")
    .optional(),
});
export type VaultGrantCreate = z.infer<typeof vaultGrantCreateSchema>;

/**
 * POST /api/v1/vault/collections/:name/rotate — a new collection key after a device was revoked:
 * the new key wrapped for every remaining member, and every live version's data key wrapped again.
 */
export const vaultRotateSchema = z.object({
  key_version: z.number().int().min(2),
  public_key: publicKeySchema,
  grants: z.array(vaultGrantInputSchema).min(1).max(100),
  /**
   * Members that do not get the new key. Whoever is shut out still has the present one, and could give itself a grant
   * until it is replaced.
   */
  without: z.array(z.string().max(100)).max(100).default([]),
  versions: z
    .array(
      z.object({
        secret: vaultSecretName,
        /** From the plan. A secret that was deleted and put again since has another id, and this data key is not for it. Commands before 0.10.1 send none. */
        secret_id: z.string().max(100).optional(),
        version: z.number().int().min(1),
        wrapped_dek: vaultEnvelopeSchema,
      }),
    )
    .max(5000),
});
export type VaultRotate = z.infer<typeof vaultRotateSchema>;

/** PUT /api/v1/vault/collections/:name/secrets/:secret — a new version of a value. */
export const vaultSecretPutSchema = z.object({
  description: z.string().trim().max(MAX_VAULT_DESCRIPTION).optional(),
  used_by: z.string().trim().max(MAX_VAULT_USED_BY).optional(),
  /** The version this value was encrypted for (it is in the additional data): the current one plus one. */
  version: z.number().int().min(1),
  key_version: z.number().int().min(1),
  wrapped_dek: vaultEnvelopeSchema,
  ciphertext: vaultSealedSchema,
});
export type VaultSecretPut = z.infer<typeof vaultSecretPutSchema>;

/** PATCH /api/v1/vault/collections/:name/secrets/:secret — the ledger, without a new version. */
export const vaultSecretPatchSchema = z.object({
  description: z.string().trim().max(MAX_VAULT_DESCRIPTION).nullable().optional(),
  used_by: z.string().trim().max(MAX_VAULT_USED_BY).nullable().optional(),
});
export type VaultSecretPatch = z.infer<typeof vaultSecretPatchSchema>;

/** POST /api/v1/vault/collections/:name/secrets/:secret/targets */
export const vaultTargetCreateSchema = z.object({
  address: z.string().trim().min(1).max(MAX_VAULT_TARGET_ADDRESS),
  /** Required for envfile targets: the person accepted that a plaintext copy stays on the device. */
  plaintext_ok: z.boolean().optional(),
});
export type VaultTargetCreate = z.infer<typeof vaultTargetCreateSchema>;

/** POST /api/v1/vault/collections/:name/secrets/:secret/targets/:id/deliveries */
export const vaultDeliveryCreateSchema = z.object({
  version: z.number().int().min(1),
  result: z.enum(["delivered", "failed"]),
  /** What the destination called it: a Secret Manager version number, an updated_at, … Never a value. */
  remote_ref: z.string().trim().max(200).optional(),
  /** The device read the value back (or the destination confirmed it) and it matched. */
  verified: z.boolean().optional(),
  note: z.string().trim().max(500).optional(),
});
export type VaultDeliveryCreate = z.infer<typeof vaultDeliveryCreateSchema>;
