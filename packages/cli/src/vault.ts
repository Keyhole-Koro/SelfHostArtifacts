import { randomBytes, type webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  MAX_VAULT_VALUE_BYTES,
  VAULT_GENERATE_BYTES,
  VAULT_NAME,
  type VaultCollectionDetail,
  type VaultCollectionSummary,
  type VaultEnvelope,
  type VaultMember,
  type VaultOwner,
  type VaultRotationPlan,
  type VaultSecretSummary,
  type VaultVersionInfo,
  type VaultVersionResponse,
  vaultContext,
} from "@artifact/shared";
import { fromUtf8, textOf, utf8 } from "./bytes.ts";
import { ArtifactError, type Session, session, signedJson } from "./client.ts";
import {
  deriveKey,
  fingerprint,
  generateKeyPair,
  importPrivateKey,
  open,
  parsePrivateJwk,
  publicKeyOfJwk,
  randomKey,
  seal,
  unwrapWith,
  wrapTo,
} from "./crypto.ts";
import { type KeyStore, keyringOff, loadVaultKeys, saveVaultKeyJson, vaultKeyFile } from "./keystore.ts";
import { loadConfig, saveConfig, writePrivateFile } from "./profile.ts";
import { newRecoveryKey, parseRecoveryKey } from "./vault/recovery-key.ts";
import { valueAsText } from "./vault/value.ts";
import { checkCommand, pipeValue } from "./vault-command.ts";

/**
 * The vault, from the device's side (docs/design.md, "金庫"). Values are encrypted and decrypted
 * here; the server only sees wrapped keys and ciphertexts. A value never goes into a return value
 * unless the person asked for it with `--reveal` in a terminal: it goes to a file or into the
 * standard input of an allowed command.
 */

// ---- this device's key ----

interface DeviceKey {
  memberId: string;
  publicKey: string;
  privateKey: webcrypto.CryptoKey;
  store: KeyStore;
}

function checkName(kind: "collection" | "secret", name: string): string {
  const trimmed = name.trim();
  if (!VAULT_NAME.test(trimmed))
    throw new ArtifactError(
      `"${name}" is not a valid ${kind} name: use letters, digits, - _ . (at most 100 characters).`,
      "bad_name",
    );
  return trimmed;
}

/** Registers this device's encryption key with the server (idempotent) and remembers the member id. */
async function registerKey(s: Session, publicKey: string): Promise<string> {
  const member = await signedJson<VaultMember & { key_changed: boolean }>(s, "PUT", "/api/v1/vault/members/me", {
    public_key: publicKey,
  });
  const config = loadConfig()!;
  if (config.vault_member_id !== member.id || config.vault_public_key !== publicKey)
    saveConfig({ ...config, vault_member_id: member.id, vault_public_key: publicKey });
  return member.id;
}

/** The vault key that the site has for this device, if any. */
async function registeredMember(s: Session): Promise<VaultMember | undefined> {
  const { members } = await signedJson<{ members: VaultMember[] }>(s, "GET", "/api/v1/vault/members");
  return members.find((m) => m.kind === "device" && m.device_id === s.config.device_id && m.revoked_at === null);
}

/** The site has a vault key for this device and it is not at hand. `unread`: why the keyring could not be read. */
function keyNotAtHand(unread: string | undefined): ArtifactError {
  const how = keyringOff()
    ? `ARTIFACT_KEYRING=file is set, so only ${vaultKeyFile()} was looked at. If the key is in this computer's keyring, run this again without that setting.`
    : unread !== undefined
      ? `It is not in ${vaultKeyFile()}, and this computer's keyring does not open (${unread}). Over SSH it is often locked: log in at the computer's own screen, or unlock the keyring, and run this again there.`
      : `It is neither in this computer's keyring nor in ${vaultKeyFile()}. If there is a backup of it, put it back.`;
  return new ArtifactError(
    `This computer has a vault key, but it cannot be read now. Nothing was changed. ${how} ` +
      "Only if the user says that it is lost for good, `artifact vault key --replace` makes a new one: this computer can then open no collection " +
      "until another one runs `artifact vault grant` for each of them, or the user runs `artifact vault recover` with the recovery key.",
    "key_not_readable",
  );
}

/**
 * This device's vault key: made and registered the first time it is needed. The private key lives
 * in the OS keyring (or a 0600 file when there is none); only the public key goes to the server.
 * The server drops every grant of a device that registers another key, so a key that is registered
 * is never replaced unless `replace` says so.
 */
export async function deviceKey(s: Session, { create = true, replace = false } = {}): Promise<DeviceKey> {
  const { keys, unread } = await loadVaultKeys();
  const stored = keys.flatMap((k) => {
    try {
      const jwk = parsePrivateJwk(k.json);
      return [{ ...k, jwk, publicKey: publicKeyOfJwk(jwk) }];
    } catch {
      return []; // damaged, so it is no key
    }
  });
  const use = async (k: (typeof stored)[number], memberId: string): Promise<DeviceKey> => ({
    memberId,
    publicKey: k.publicKey,
    privateKey: await importPrivateKey(k.jwk),
    store: k.store === "kernel" ? await saveVaultKeyJson(k.json) : k.store,
  });
  if (!replace) {
    const config = loadConfig();
    const known = stored.find((k) => k.publicKey === config?.vault_public_key);
    if (known && config?.vault_member_id) return use(known, config.vault_member_id);
  }
  const member = await registeredMember(s);
  if (!replace) {
    const mine = member ? stored.find((k) => k.publicKey === member.public_key) : stored[0];
    if (mine) return use(mine, await registerKey(s, mine.publicKey));
    if (member) throw keyNotAtHand(unread);
    if (!create)
      throw new ArtifactError("This device has no vault key yet. Run `artifact vault key` to make one.", "no_key");
  }
  const pair = await generateKeyPair();
  const store = await saveVaultKeyJson(JSON.stringify(pair.privateJwk));
  const memberId = await registerKey(s, pair.publicKey);
  return { memberId, publicKey: pair.publicKey, privateKey: await importPrivateKey(pair.privateJwk), store };
}

export interface DeviceKeyInfo {
  member_id: string;
  fingerprint: string;
  store: KeyStore;
  device_name: string | undefined;
}

/** Makes (if needed, or when `replace` asks for another) and shows this device's key: the fingerprint is what the owner compares before granting. */
export async function vaultKey({ replace = false } = {}): Promise<DeviceKeyInfo> {
  const s = session();
  const key = await deviceKey(s, { replace });
  return {
    member_id: key.memberId,
    fingerprint: await fingerprint(key.publicKey),
    store: key.store,
    device_name: s.config.device_name,
  };
}

// ---- the owner key and the recovery secret ----

/** What the owner key under the recovery key is bound to. */
const OWNER_KEY = vaultContext.ownerKey("recovery");

export interface InitResult {
  device: DeviceKeyInfo;
  /** Set only when the owner key was made now: the recovery secret, shown once. */
  recovery_key?: string;
  owner_existed: boolean;
}

/**
 * First-time setup: this device's key, and the owner key wrapped under a new recovery secret.
 * The recovery secret is returned once and never stored; the person keeps it in a password manager
 * or on paper. Without it, losing every device means losing every collection.
 */
export async function vaultInit(): Promise<InitResult> {
  const s = session();
  const key = await deviceKey(s);
  const device = {
    member_id: key.memberId,
    fingerprint: await fingerprint(key.publicKey),
    store: key.store,
    device_name: s.config.device_name,
  };
  const existing = await ownerOrNull(s);
  if (existing) return { device, owner_existed: true };
  const owner = await generateKeyPair();
  const recovery = newRecoveryKey();
  const envelope = await seal(
    await deriveKey(recovery.bytes, OWNER_KEY),
    OWNER_KEY,
    utf8(JSON.stringify(owner.privateJwk)),
  );
  await signedJson(s, "PUT", "/api/v1/vault/owner", {
    public_key: owner.publicKey,
    wraps: [{ wrapped_by: "recovery", envelope }],
  });
  return { device, recovery_key: recovery.text, owner_existed: false };
}

async function ownerOrNull(s: Session): Promise<VaultOwner | null> {
  try {
    return await signedJson<VaultOwner>(s, "GET", "/api/v1/vault/owner");
  } catch (e) {
    if (e instanceof ArtifactError && e.code === "no_owner") return null;
    throw e;
  }
}

async function requireOwner(s: Session): Promise<VaultOwner> {
  const owner = await ownerOrNull(s);
  if (!owner)
    throw new ArtifactError(
      "The vault has no owner key yet. Run `artifact vault init` once (it prints the recovery key).",
      "no_owner",
    );
  return owner;
}

/** Opens the owner's private key with the recovery secret. */
async function ownerPrivateKey(owner: VaultOwner, recoveryKey: string): Promise<webcrypto.CryptoKey> {
  const wrap = owner.wraps.find((w) => w.wrapped_by === "recovery");
  if (!wrap) throw new ArtifactError("The owner key has no recovery wrap.", "no_recovery");
  const key = await deriveKey(parseRecoveryKey(recoveryKey), OWNER_KEY);
  let json: string;
  try {
    json = fromUtf8(await open(key, OWNER_KEY, wrap.envelope));
  } catch {
    throw new ArtifactError(
      "The recovery key does not open the owner key. Check the characters (0 and O, 1 and l are the same).",
      "bad_recovery_key",
    );
  }
  return importPrivateKey(parsePrivateJwk(json));
}

// ---- collections ----

async function collection(s: Session, name: string): Promise<VaultCollectionDetail> {
  return signedJson<VaultCollectionDetail>(
    s,
    "GET",
    `/api/v1/vault/collections/${encodeURIComponent(checkName("collection", name))}`,
  );
}

/** The collection's private key (as the JWK bytes that were wrapped, and imported), opened with this device's grant. */
async function openCollectionKey(
  key: DeviceKey,
  detail: VaultCollectionDetail,
): Promise<{ jwk: Uint8Array; privateKey: webcrypto.CryptoKey }> {
  if (!detail.my_grant)
    throw new ArtifactError(
      `This device cannot open "${detail.name}". A device that can must run \`artifact vault grant ${detail.name} ${key.memberId}\`.`,
      "no_grant",
    );
  const jwk = await unwrapWith(
    key.privateKey,
    key.publicKey,
    vaultContext.collectionKey(detail.name, detail.key_version, key.memberId),
    detail.my_grant,
  );
  return { jwk, privateKey: await importPrivateKey(parsePrivateJwk(fromUtf8(jwk))) };
}

export async function vaultCreate(name: string): Promise<VaultCollectionDetail> {
  const s = session();
  const cname = checkName("collection", name);
  const key = await deviceKey(s);
  const owner = await requireOwner(s);
  const pair = await generateKeyPair();
  const jwk = utf8(JSON.stringify(pair.privateJwk));
  const grants = [
    {
      member_id: key.memberId,
      envelope: await wrapTo(key.publicKey, vaultContext.collectionKey(cname, 1, key.memberId), jwk),
    },
    {
      member_id: owner.member_id,
      envelope: await wrapTo(owner.public_key, vaultContext.collectionKey(cname, 1, owner.member_id), jwk),
    },
  ];
  return signedJson<VaultCollectionDetail>(s, "POST", "/api/v1/vault/collections", {
    name: cname,
    public_key: pair.publicKey,
    grants,
  });
}

export async function vaultCollections(): Promise<{ member_id: string | null; collections: VaultCollectionSummary[] }> {
  return signedJson(session(), "GET", "/api/v1/vault/collections");
}

export async function vaultSecrets(
  collectionName: string,
): Promise<{ collection: string; secrets: VaultSecretSummary[] }> {
  return signedJson(
    session(),
    "GET",
    `/api/v1/vault/collections/${encodeURIComponent(checkName("collection", collectionName))}/secrets`,
  );
}

export interface VaultSecretDetail extends VaultSecretSummary {
  collection: string;
  versions: VaultVersionInfo[];
}

export async function vaultSecret(collectionName: string, secretName: string): Promise<VaultSecretDetail> {
  return signedJson(
    session(),
    "GET",
    `/api/v1/vault/collections/${encodeURIComponent(checkName("collection", collectionName))}/secrets/${encodeURIComponent(checkName("secret", secretName))}`,
  );
}

export interface VaultDeviceInfo extends VaultMember {
  fingerprint: string;
}

/** Members with their fingerprints, computed here from the public keys. */
export async function vaultDevices(): Promise<VaultDeviceInfo[]> {
  const { members } = await signedJson<{ members: VaultMember[] }>(session(), "GET", "/api/v1/vault/members");
  return Promise.all(members.map(async (m) => ({ ...m, fingerprint: await fingerprint(m.public_key) })));
}

// ---- values ----

export type ValueSource = { file: string } | { generate: number } | { value: string } | { bytes: Uint8Array };

/** The value without a newline at its end, which is almost always the editor's or echo's, not the secret's. In bytes that are no text it belongs to them. */
export function withoutNewline(bytes: Uint8Array): Uint8Array {
  if (bytes.at(-1) !== 10 || textOf(bytes) === undefined) return bytes;
  return bytes.subarray(0, bytes.at(-2) === 13 ? -2 : -1);
}

function readValue(source: ValueSource): Uint8Array {
  let bytes: Uint8Array;
  if ("file" in source) {
    const path = resolve(source.file);
    try {
      bytes = withoutNewline(new Uint8Array(readFileSync(path)));
    } catch {
      throw new ArtifactError(`${path} cannot be read.`, "file_not_found");
    }
  } else if ("bytes" in source) {
    bytes = source.bytes;
  } else if ("generate" in source) {
    const n = source.generate || VAULT_GENERATE_BYTES;
    if (!Number.isInteger(n) || n < 16 || n > 128)
      throw new ArtifactError("Generate between 16 and 128 random bytes.", "bad_args");
    bytes = utf8(randomBytes(n).toString("base64url"));
  } else {
    bytes = utf8(source.value);
  }
  if (bytes.length === 0) throw new ArtifactError("The value is empty.", "empty");
  if (bytes.length > MAX_VAULT_VALUE_BYTES)
    throw new ArtifactError(
      `The value is ${bytes.length} bytes; a vault value is at most ${MAX_VAULT_VALUE_BYTES}.`,
      "too_large",
    );
  return bytes;
}

export interface PutResult {
  collection: string;
  name: string;
  version: number;
  bytes: number;
  generated: boolean;
}

/**
 * Encrypts a value under a fresh data key, wraps the data key for the collection's current key,
 * and puts it as the next version. Needs no grant: anyone with a device may drop a value in.
 */
export async function vaultPut(
  collectionName: string,
  secretName: string,
  source: ValueSource,
  ledger: { description?: string; usedBy?: string } = {},
): Promise<PutResult> {
  const s = session();
  const cname = checkName("collection", collectionName);
  const sname = checkName("secret", secretName);
  const bytes = readValue(source);
  let answered: number | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    const detail = await collection(s, cname);
    const version = (answered ?? (await currentVersion(s, cname, sname))) + 1;
    const dek = randomKey();
    const ciphertext = await seal(dek, vaultContext.value(cname, sname, version), bytes);
    const wrappedDek = await wrapTo(detail.public_key, vaultContext.dataKey(cname, sname, version), dek);
    try {
      const r = await signedJson<{ version: number }>(
        s,
        "PUT",
        `/api/v1/vault/collections/${encodeURIComponent(cname)}/secrets/${encodeURIComponent(sname)}`,
        {
          ...(ledger.description !== undefined ? { description: ledger.description } : {}),
          ...(ledger.usedBy !== undefined ? { used_by: ledger.usedBy } : {}),
          version,
          key_version: detail.key_version,
          wrapped_dek: wrappedDek,
          ciphertext,
        },
      );
      return {
        collection: cname,
        name: sname,
        version: r.version,
        bytes: bytes.length,
        generated: "generate" in source,
      };
    } catch (e) {
      if (!(e instanceof ArtifactError) || (e.code !== "version_conflict" && e.code !== "key_rotated") || attempt === 2)
        throw e;
      // Someone put a version or rotated the key in between, or this device may not read which version there is:
      // encrypt again for the new state, which a version conflict names.
      const now = e.details["current_version"];
      answered = typeof now === "number" ? now : undefined;
    }
  }
  throw new ArtifactError("The secret kept changing while putting it. Try again.", "conflict");
}

async function currentVersion(s: Session, cname: string, sname: string): Promise<number> {
  try {
    const detail = await signedJson<VaultSecretDetail>(
      s,
      "GET",
      `/api/v1/vault/collections/${encodeURIComponent(cname)}/secrets/${encodeURIComponent(sname)}`,
    );
    return detail.current_version;
  } catch (e) {
    if (e instanceof ArtifactError && e.code === "not_found") return 0;
    // Putting needs no grant; reading the version does. When there is one already, the server's answer to the put names it.
    if (e instanceof ArtifactError && e.code === "no_grant") return 0;
    throw e;
  }
}

/**
 * Opens one version (the latest unless given) with this device's key: grant → collection key →
 * data key → value. The value lives in memory only; callers deliver it and drop it.
 */
export async function openSecret(
  s: Session,
  collection: string,
  secret: string,
  version?: number,
): Promise<{ version: number; value: Uint8Array }> {
  const cname = checkName("collection", collection);
  const sname = checkName("secret", secret);
  const key = await deviceKey(s, { create: false });
  const r = await signedJson<VaultVersionResponse>(
    s,
    "GET",
    `/api/v1/vault/collections/${encodeURIComponent(cname)}/secrets/${encodeURIComponent(sname)}/versions/${version ?? "latest"}`,
  );
  const collectionKey = await importPrivateKey(
    parsePrivateJwk(
      fromUtf8(
        await unwrapWith(
          key.privateKey,
          key.publicKey,
          vaultContext.collectionKey(cname, r.key_version, key.memberId),
          r.grant,
        ),
      ),
    ),
  );
  const dek = await unwrapWith(
    collectionKey,
    r.collection_public_key,
    vaultContext.dataKey(cname, sname, r.version),
    r.wrapped_dek,
  );
  return { version: r.version, value: await open(dek, vaultContext.value(cname, sname, r.version), r.ciphertext) };
}

/** Where a value goes. Only a person at a terminal gets `reveal`. */
export type ValueSink = { file: string } | { command: string[] } | { reveal: true };

/** Commands a value may be piped into, and only for the uses listed in vault-command.ts. The value goes to their standard input, never to an argument. */
export { ALLOWED_COMMANDS } from "./vault-command.ts";

export interface UseResult {
  collection: string;
  name: string;
  version: number;
  bytes: number;
  /** Where it went: the file path, the command, or the value itself for `reveal`. */
  delivered:
    | { file: string }
    | { command: string; exit_code: number; stdout: string; stderr: string }
    | { value: Uint8Array };
}

/** Opens a version (the latest unless given) with this device's key and delivers it without showing it. */
export async function vaultUse(
  collectionName: string,
  secretName: string,
  sink: ValueSink,
  version?: number,
): Promise<UseResult> {
  // Checked before anything is opened; what runs is rebuilt from the checked parts.
  const plan = "command" in sink ? checkCommand(sink.command) : undefined;
  const s = session();
  const cname = checkName("collection", collectionName);
  const sname = checkName("secret", secretName);
  const opened = await openSecret(s, cname, sname, version);
  const value = opened.value;
  const base = { collection: cname, name: sname, version: opened.version, bytes: value.length };
  if ("file" in sink) {
    const path = resolve(sink.file);
    writePrivateFile(path, value);
    return { ...base, delivered: { file: path } };
  }
  if (plan) {
    if (plan.tool === "wrangler" || plan.tool === "circleci") valueAsText(value, plan.tool);
    // Its output comes back with anything that contains the value withheld.
    const result = await pipeValue(plan, value);
    if (result.exit_code !== 0)
      throw new ArtifactError(
        `${plan.display} exited with ${result.exit_code}: ${(result.stderr || result.stdout).slice(0, 500) || "(no output)"}`,
        "command_failed",
        { ...result },
      );
    return { ...base, delivered: { command: plan.display, ...result } };
  }
  return { ...base, delivered: { value } };
}

export async function vaultLedger(
  collectionName: string,
  secretName: string,
  patch: { description?: string | null; usedBy?: string | null },
): Promise<VaultSecretSummary> {
  const body: Record<string, unknown> = {};
  if (patch.description !== undefined) body["description"] = patch.description;
  if (patch.usedBy !== undefined) body["used_by"] = patch.usedBy;
  return signedJson(
    session(),
    "PATCH",
    `/api/v1/vault/collections/${encodeURIComponent(checkName("collection", collectionName))}/secrets/${encodeURIComponent(checkName("secret", secretName))}`,
    body,
  );
}

export async function vaultDestroy(
  collectionName: string,
  secretName: string,
  version?: number,
): Promise<{ destroyed?: boolean; deleted?: boolean; version?: number }> {
  const s = session();
  const path = `/api/v1/vault/collections/${encodeURIComponent(checkName("collection", collectionName))}/secrets/${encodeURIComponent(checkName("secret", secretName))}`;
  if (version === undefined) return signedJson(s, "DELETE", path);
  if (!Number.isInteger(version) || version < 1) throw new ArtifactError("The version is a number from 1.", "bad_args");
  return signedJson(s, "DELETE", `${path}/versions/${version}`);
}

// ---- who can read ----

async function findMember(s: Session, who: string): Promise<VaultMember> {
  const { members } = await signedJson<{ members: VaultMember[] }>(s, "GET", "/api/v1/vault/members");
  const live = members.filter((m) => m.revoked_at === null && m.kind === "device");
  const hits = live.filter((m) => m.id === who || m.device_id === who || m.device_name === who);
  if (hits.length === 1) return hits[0]!;
  if (hits.length > 1)
    throw new ArtifactError(
      `"${who}" matches ${hits.length} devices. Use the member id: ${hits.map((m) => `${m.id} (${m.device_name ?? m.device_id})`).join(", ")}.`,
      "ambiguous",
    );
  throw new ArtifactError(
    `No device with a vault key is named "${who}". \`artifact vault devices\` lists them; the device itself runs \`artifact vault key\` first.`,
    "unknown_member",
  );
}

export interface GrantResult {
  collection: string;
  member: VaultDeviceInfo;
}

/** Wraps the collection key for another device. Compare the fingerprint with `artifact vault key` on that device first. */
export async function vaultGrant(collectionName: string, who: string): Promise<GrantResult> {
  const s = session();
  const key = await deviceKey(s, { create: false });
  const detail = await collection(s, collectionName);
  const target = await findMember(s, who);
  const { jwk } = await openCollectionKey(key, detail);
  const envelope = await wrapTo(
    target.public_key,
    vaultContext.collectionKey(detail.name, detail.key_version, target.id),
    jwk,
  );
  await signedJson(s, "POST", `/api/v1/vault/collections/${encodeURIComponent(detail.name)}/grants`, {
    member_id: target.id,
    key_version: detail.key_version,
    envelope,
  });
  return { collection: detail.name, member: { ...target, fingerprint: await fingerprint(target.public_key) } };
}

export interface RotateResult {
  collection: string;
  key_version: number;
  members: number;
  versions: number;
}

/** What the server answers when the collection changed after the rotation was planned. Nothing was written then. */
const CHANGED_MEANWHILE = new Set(["key_rotated", "versions_missing", "members_changed"]);

/** Replaces the collection key, re-wrapping it for the remaining members and every live version's data key. */
export async function vaultRotate(collectionName: string): Promise<RotateResult> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await rotateOnce(collectionName);
    } catch (e) {
      // Someone put a value, or changed who can read, in between: plan again from the new state.
      if (e instanceof ArtifactError && CHANGED_MEANWHILE.has(e.code) && attempt < 2) continue;
      throw e;
    }
  }
}

async function rotateOnce(collectionName: string): Promise<RotateResult> {
  const s = session();
  const key = await deviceKey(s, { create: false });
  const cname = checkName("collection", collectionName);
  const detail = await collection(s, cname);
  const plan = await signedJson<VaultRotationPlan>(
    s,
    "GET",
    `/api/v1/vault/collections/${encodeURIComponent(cname)}/rotation`,
  );
  // Another rotation came between the two answers: this device's grant in the first opens the key before the one in the plan.
  if (plan.key_version !== detail.key_version)
    throw new ArtifactError(
      `The key of ${cname} was replaced by another computer at the same moment. Run it again.`,
      "key_rotated",
    );
  const { privateKey: oldPrivate } = await openCollectionKey(key, detail);
  const next = await generateKeyPair();
  const nextVersion = plan.key_version + 1;
  const jwk = utf8(JSON.stringify(next.privateJwk));
  const owner = await requireOwner(s);
  const memberIds = new Set([...plan.members.map((m) => m.id), key.memberId, owner.member_id]);
  const grants = [];
  for (const id of memberIds) {
    const member =
      id === owner.member_id
        ? { id: owner.member_id, public_key: owner.public_key }
        : id === key.memberId
          ? { id: key.memberId, public_key: key.publicKey }
          : plan.members.find((m) => m.id === id)!;
    grants.push({
      member_id: id,
      envelope: await wrapTo(member.public_key, vaultContext.collectionKey(cname, nextVersion, id), jwk),
    });
  }
  const versions = [];
  for (const v of plan.versions) {
    const dek = await unwrapWith(
      oldPrivate,
      plan.public_key,
      vaultContext.dataKey(cname, v.secret, v.version),
      v.wrapped_dek,
    );
    versions.push({
      secret: v.secret,
      ...(v.secret_id ? { secret_id: v.secret_id } : {}),
      version: v.version,
      wrapped_dek: await wrapTo(next.publicKey, vaultContext.dataKey(cname, v.secret, v.version), dek),
    });
  }
  const r = await signedJson<VaultCollectionDetail>(
    s,
    "POST",
    `/api/v1/vault/collections/${encodeURIComponent(cname)}/rotate`,
    { key_version: nextVersion, public_key: next.publicKey, grants, versions },
  );
  return { collection: cname, key_version: r.key_version, members: grants.length, versions: versions.length };
}

export interface RevokeResult extends RotateResult {
  removed: boolean;
  member: string;
}

/** Takes a device's grant away and rotates the key, since that device may have copied the old one. */
export async function vaultRevoke(collectionName: string, who: string): Promise<RevokeResult> {
  const s = session();
  const cname = checkName("collection", collectionName);
  const target = await findMember(s, who);
  const { removed } = await signedJson<{ removed: boolean }>(
    s,
    "DELETE",
    `/api/v1/vault/collections/${encodeURIComponent(cname)}/grants/${encodeURIComponent(target.id)}`,
  );
  const rotated = await vaultRotate(cname);
  return { ...rotated, removed, member: target.id };
}

export interface RecoverResult {
  device: DeviceKeyInfo;
  collections: string[];
}

/**
 * With the recovery key, opens the owner key and gives this device a grant on every collection.
 * For when every device that could read was lost or replaced.
 */
export async function vaultRecover(recoveryKey: string): Promise<RecoverResult> {
  const s = session();
  const key = await deviceKey(s);
  const owner = await requireOwner(s);
  const ownerKey = await ownerPrivateKey(owner, recoveryKey);
  const { collections } = await vaultCollections();
  const granted: string[] = [];
  for (const c of collections) {
    if (c.readable) continue;
    const detail = await collection(s, c.name);
    const ownerGrant = await signedJson<{ grant: VaultEnvelope | null }>(
      s,
      "GET",
      `/api/v1/vault/collections/${encodeURIComponent(c.name)}/owner-grant`,
    );
    if (!ownerGrant.grant) continue;
    const jwk = await unwrapWith(
      ownerKey,
      owner.public_key,
      vaultContext.collectionKey(c.name, detail.key_version, owner.member_id),
      ownerGrant.grant,
    );
    const envelope = await wrapTo(
      key.publicKey,
      vaultContext.collectionKey(c.name, detail.key_version, key.memberId),
      jwk,
    );
    await signedJson(s, "POST", `/api/v1/vault/collections/${encodeURIComponent(c.name)}/grants`, {
      member_id: key.memberId,
      key_version: detail.key_version,
      envelope,
    });
    granted.push(c.name);
  }
  return {
    device: {
      member_id: key.memberId,
      fingerprint: await fingerprint(key.publicKey),
      store: key.store,
      device_name: s.config.device_name,
    },
    collections: granted,
  };
}
