import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { profileDir, profileName, writePrivateFile } from "./profile.ts";

/**
 * Where the device's vault key (a P-256 private key as JWK JSON) lives: the operating system's
 * keyring when there is one (GNOME Keyring / KWallet through libsecret, the macOS Keychain, the
 * Windows Credential Manager, via @napi-rs/keyring), else a 0600 file in the profile directory.
 * `ARTIFACT_KEYRING=file` forces the file, for servers without a keyring and for tests.
 */

export type KeyStore = "keyring" | "file";

const SERVICE = "artifact";
const account = () => `${profileName()}/vault-key`;
export const vaultKeyFile = () => join(profileDir(), "vault-key.json");

interface KeyringEntry {
  getPassword(): string | null;
  setPassword(value: string): void;
  deletePassword(): boolean;
}

export interface KeyringLibrary {
  Entry: new (service: string, user: string, options: { linux: { store: string } }) => KeyringEntry;
}

/** Loaded only when it is needed; a test puts its own in place. */
export const keyringLibrary = { load: () => import("@napi-rs/keyring") as Promise<KeyringLibrary> };

/** Set by `ARTIFACT_KEYRING=file`: the keyring is neither read nor written. */
export const keyringOff = (): boolean => process.env["ARTIFACT_KEYRING"] === "file";

/**
 * The key's place in the keyring; throws when there is no keyring to be reached. On Linux the library must
 * be told which one is meant: by itself it turns to the kernel's when no keyring service answers (over SSH,
 * on a server), which says "no such key" instead of an error, and forgets what is put into it at a restart.
 */
async function keyringEntry(store: "secret-service" | "keyutils" = "secret-service"): Promise<KeyringEntry> {
  const { Entry } = await keyringLibrary.load();
  return new Entry(SERVICE, account(), { linux: { store } });
}

export interface StoredKey {
  json: string;
  /** "kernel": the Linux kernel's keyring, where up to 0.10.0 the key went without a keyring service. It is gone after a restart. */
  store: KeyStore | "kernel";
}

/** Every vault key kept on this computer, the keyring's first. `unread` says why the keyring could not be read, when it could not. */
export async function loadVaultKeys(): Promise<{ keys: StoredKey[]; unread?: string }> {
  const keys: StoredKey[] = [];
  let unread: string | undefined;
  if (!keyringOff()) {
    try {
      const json = (await keyringEntry()).getPassword();
      if (json) keys.push({ json, store: "keyring" });
    } catch (e) {
      unread = (e as Error).message.trim().replace(/\s+/g, " ");
    }
  }
  if (existsSync(vaultKeyFile())) keys.push({ json: readFileSync(vaultKeyFile(), "utf8"), store: "file" });
  if (!keyringOff() && process.platform === "linux") {
    try {
      const json = (await keyringEntry("keyutils")).getPassword();
      if (json) keys.push({ json, store: "kernel" });
    } catch {
      // nothing there
    }
  }
  return { keys, unread };
}

/** Keeps the key in the keyring when it works, else in the file. Returns where it went. */
export async function saveVaultKeyJson(json: string): Promise<KeyStore> {
  if (!keyringOff()) {
    try {
      const entry = await keyringEntry();
      entry.setPassword(json);
      if (entry.getPassword() === json) {
        if (existsSync(vaultKeyFile())) unlinkSync(vaultKeyFile());
        return "keyring";
      }
    } catch {
      // fall back to the file
    }
  }
  writePrivateFile(vaultKeyFile(), json);
  return "file";
}

export async function deleteVaultKey(): Promise<void> {
  if (!keyringOff()) {
    try {
      (await keyringEntry()).deletePassword();
    } catch {
      // nothing stored there
    }
  }
  if (existsSync(vaultKeyFile())) unlinkSync(vaultKeyFile());
}
