import type { webcrypto } from "node:crypto";
import { join } from "node:path";
import type { VaultMember } from "@rolltop/shared";
import { type Session, session, signedJson } from "../client.ts";
import { fingerprint, generateKeyPair, importPrivateKey, parsePrivateJwk, publicKeyOfJwk } from "../crypto.ts";
import { CommandError } from "../error.ts";
import { alone } from "../lock.ts";
import { changeConfig, loadConfig, profileDir } from "../profile.ts";
import { type KeyStore, keyringOff, loadVaultKeys, type StoredKey, saveVaultKey, vaultKeyFile } from "./keystore.ts";
import { listMembers } from "./members.ts";

/** This computer's key to the vault. The private half stays in the key store; the site gets the public one. */
export interface DeviceKey {
  memberId: string;
  publicKey: string;
  privateKey: webcrypto.CryptoKey;
  store: KeyStore;
}

/** Tells the site this computer's public key (again, if it has it), and notes it in the settings with the member id. */
async function registerKey(s: Session, publicKey: string): Promise<string> {
  const member = await signedJson<VaultMember>(s, "PUT", "/api/v1/vault/members/me", { public_key: publicKey });
  await changeConfig((config) =>
    config.vault_member_id === member.id && config.vault_public_key === publicKey
      ? undefined
      : { ...config, vault_member_id: member.id, vault_public_key: publicKey },
  );
  return member.id;
}

/** The vault key that the site has for this computer, if any. */
async function registeredMember(s: Session): Promise<VaultMember | undefined> {
  const members = await listMembers(s);
  return members.find((m) => m.device_id === s.config.device_id && m.revoked_at === null);
}

/** The site has a vault key for this device and it is not at hand. `unread`: why the keyring could not be read. */
function keyNotAtHand(unread: string | undefined): CommandError {
  const how = keyringOff()
    ? `ROLLTOP_KEYRING=file is set, so only ${vaultKeyFile()} was looked at. If the key is in this computer's keyring, run this again without that setting.`
    : unread !== undefined
      ? `It is not in ${vaultKeyFile()}, and this computer's keyring does not open (${unread}). Over SSH it is often locked: log in at the computer's own screen, or unlock the keyring, and run this again there.`
      : `It is neither in this computer's keyring nor in ${vaultKeyFile()}. If there is a backup of it, put it back.`;
  return new CommandError(
    `This computer has a vault key, but it cannot be read now. Nothing was changed. ${how} ` +
      "Only if the user says that it is lost for good, `rolltop vault key --replace` makes a new one: this computer can then open no collection " +
      "until another one runs `rolltop vault grant` for each of them, or the user runs `rolltop vault recover` with the recovery key.",
    "key_not_readable",
  );
}

interface UsableKey extends StoredKey {
  jwk: webcrypto.JsonWebKey;
  publicKey: string;
}

/** What the key store has. A damaged key is no key. */
async function usableKeys(): Promise<{ stored: UsableKey[]; unread?: string }> {
  const { keys, unread } = await loadVaultKeys();
  const stored = keys.flatMap((key) => {
    try {
      const jwk = parsePrivateJwk(key.json);
      return [{ ...key, jwk, publicKey: publicKeyOfJwk(jwk) }];
    } catch {
      return [];
    }
  });
  return { stored, unread };
}

const use = async (key: UsableKey, memberId: string): Promise<DeviceKey> => ({
  memberId,
  publicKey: key.publicKey,
  privateKey: await importPrivateKey(key.jwk),
  store: key.store === "kernel" ? await saveVaultKey(key.json) : key.store,
});

/** Makes a key and registers it. The site drops every grant of a computer that had another one. */
async function newDeviceKey(s: Session): Promise<DeviceKey> {
  const { publicKey, privateJwk } = await generateKeyPair();
  const store = await saveVaultKey(JSON.stringify(privateJwk));
  const memberId = await registerKey(s, publicKey);
  return { memberId, publicKey, privateKey: await importPrivateKey(privateJwk), store };
}

/** This computer's key, made the first time that it is needed unless `create` is false. One that is registered is never replaced here. */
export function deviceKey(s: Session, { create = true } = {}): Promise<DeviceKey> {
  const find = () => findKey(s, create);
  // Of several commands that need the first key at once one makes it, and the others wait and find that one. If each made
  // its own, the site could end up with another one than this computer.
  return loadConfig()?.vault_public_key ? find() : alone(join(profileDir(), "vault-key.lock"), find);
}

async function findKey(s: Session, create: boolean): Promise<DeviceKey> {
  const { stored, unread } = await usableKeys();
  const config = loadConfig();
  const known = stored.find((k) => k.publicKey === config?.vault_public_key);
  if (known && config?.vault_member_id) return use(known, config.vault_member_id);
  const member = await registeredMember(s);
  const mine = member ? stored.find((k) => k.publicKey === member.public_key) : stored[0];
  if (mine) return use(mine, await registerKey(s, mine.publicKey));
  if (member) throw keyNotAtHand(unread);
  if (!create)
    throw new CommandError("This device has no vault key yet. Run `rolltop vault key` to make one.", "no_key");
  return newDeviceKey(s);
}

export interface DeviceKeyInfo {
  member_id: string;
  /** What the owner compares before granting. */
  fingerprint: string;
  store: KeyStore;
  device_name: string | undefined;
}

export const keyInfo = async (s: Session, key: DeviceKey): Promise<DeviceKeyInfo> => ({
  member_id: key.memberId,
  fingerprint: await fingerprint(key.publicKey),
  store: key.store,
  device_name: s.config.device_name,
});

/** Shows this computer's key, after making it if there is none, or another one if `replace` asks for that. */
export async function vaultKey({ replace = false } = {}): Promise<DeviceKeyInfo> {
  const s = session();
  if (!replace) return keyInfo(s, await deviceKey(s));
  await listMembers(s); // a site that does not answer must not cost this computer the key that it has
  return keyInfo(s, await newDeviceKey(s));
}
