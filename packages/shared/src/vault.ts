import type { Envelope, Sealed } from "./envelope.ts";

/**
 * The vault: secrets kept so that only the owner's and the devices' keys can open them. The site
 * stores ciphertexts, public keys and wrapped keys; it never holds a private key or a plaintext.
 * See docs/design.md, "金庫".
 *
 * Keys, from the outside in:
 *   recovery key (and later a passkey)  →  owner key
 *   owner key, each device's key        →  collection key (one per collection, replaced when a device is revoked)
 *   collection key                      →  data key (one per secret version)
 *   data key                            →  the value
 *
 * Wrapping to a public key uses envelope v1 from the secret handoff (one-time ECDH P-256 → HKDF-SHA256
 * → AES-256-GCM); the HKDF info and the additional data are VAULT_INFO "\0" <context>, where the
 * context names what is wrapped (see vaultContext), so a wrapped key cannot be moved to another place.
 * Symmetric envelopes (the value under its data key, the owner key under the recovery key) are
 * AES-256-GCM with the same additional data.
 */
export const VAULT_INFO = "artifact-vault v1";

/** Collection and secret names: like environment variable or file names, 1 to 100 characters. */
export const VAULT_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;
export const MAX_VAULT_NAME = 100;
export const MAX_VAULT_DESCRIPTION = 200;
export const MAX_VAULT_USED_BY = 500;
/** A value is at most 64 KiB, the same as Secret Manager. */
export const MAX_VAULT_VALUE_BYTES = 64 * 1024;
/** How many bytes of generated secret `vault put --generate` makes by default. */
export const VAULT_GENERATE_BYTES = 32;

/** Something encrypted to a P-256 public key (envelope v1). */
export type VaultEnvelope = Envelope;
/** Something encrypted with a symmetric key: the value under its data key, or the owner key under the recovery key. */
export type VaultSealed = Sealed;

/**
 * The HKDF info / additional data for each kind of wrap. Every part that identifies the place is
 * included, so moving a ciphertext to another collection, secret, version or member fails to open.
 */
export const vaultContext = {
  /** A collection's private key, wrapped for one member. */
  collectionKey: (collection: string, keyVersion: number, memberId: string) =>
    `${VAULT_INFO}\0collection-key\0${collection}\0${keyVersion}\0${memberId}`,
  /** A secret version's data key, wrapped for the collection key. */
  dataKey: (collection: string, secret: string, version: number) =>
    `${VAULT_INFO}\0data-key\0${collection}\0${secret}\0${version}`,
  /** A secret version's value, under its data key. */
  value: (collection: string, secret: string, version: number) =>
    `${VAULT_INFO}\0value\0${collection}\0${secret}\0${version}`,
  /** The owner's private key, under the recovery key. */
  ownerKey: (wrappedBy: string) => `${VAULT_INFO}\0owner-key\0${wrappedBy}`,
  /** What a device that lets itself into a collection signs with the collection's private key. */
  selfGrant: (collection: string, keyVersion: number, memberId: string, { epk, iv, ct }: VaultEnvelope) =>
    `${VAULT_INFO}\0self-grant\0${collection}\0${keyVersion}\0${memberId}\0${epk}\0${iv}\0${ct}`,
};

export type VaultMemberKind = "device" | "owner";

export interface VaultMember {
  id: string;
  kind: VaultMemberKind;
  device_id: string | null;
  /** The device's name, for people; the fingerprint is computed from public_key on each side. */
  device_name: string | null;
  public_key: string;
  created_at: string;
  revoked_at: string | null;
}

/** Somebody who can read a collection, as a list tells of them. */
export type VaultReader = Pick<VaultMember, "id" | "kind" | "device_name">;

export interface VaultCollectionSummary {
  name: string;
  key_version: number;
  members: number;
  /** Who these members are. Older sites do not say. */
  readers?: VaultReader[];
  secrets: number;
  /** True when the calling device holds a grant for the current key. */
  readable: boolean;
  created_at: string;
  updated_at: string;
}

export interface VaultCollectionDetail extends VaultCollectionSummary {
  public_key: string;
  /** Members with a grant for the current key. */
  grants: VaultMember[];
  /** The collection key wrapped for the calling device, when it has one. */
  my_grant: VaultEnvelope | null;
}

export interface VaultSecretSummary {
  name: string;
  description: string | null;
  used_by: string | null;
  current_version: number;
  /** Versions that still hold a value. */
  live_versions: number;
  created_at: string;
  updated_at: string;
}

export interface VaultVersionInfo {
  version: number;
  key_version: number;
  created_by: string;
  created_at: string;
  destroyed_at: string | null;
}

/** What a device needs to open one version: the ciphertext, the wrapped data key and its own grant. */
export interface VaultVersionResponse {
  collection: string;
  secret: string;
  version: number;
  key_version: number;
  wrapped_dek: VaultEnvelope;
  ciphertext: VaultSealed;
  /** The collection key (of `key_version`) wrapped for the calling device. */
  grant: VaultEnvelope;
  /** The collection public key of that key version, needed to unwrap the grant. */
  collection_public_key: string;
}

export interface VaultOwner {
  member_id: string;
  public_key: string;
  wraps: { wrapped_by: string; envelope: VaultSealed; created_at: string }[];
}

/** Everything a rotation needs: who keeps a grant, and every live version to re-wrap. */
export interface VaultRotationPlan {
  key_version: number;
  public_key: string;
  members: VaultMember[];
  /** `secret_id` goes back with the wrapped data key. A site before 0.10.1 sends none. */
  versions: { secret: string; secret_id?: string; version: number; key_version: number; wrapped_dek: VaultEnvelope }[];
}
