import type { VaultMember, VaultOwner, VaultReader } from "@rolltop/shared";
import { type Session, session, signedJson } from "../client.ts";
import { fingerprint } from "../crypto.ts";
import { CommandError } from "../error.ts";
import type { KeyHolder } from "./known-keys.ts";

/** Who has a key in the vault: computers, and the owner, whose key opens every collection. */

export async function listMembers(s: Session): Promise<VaultMember[]> {
  const { members } = await signedJson<{ members: VaultMember[] }>(s, "GET", "/api/v1/vault/members");
  return members;
}

export interface VaultDeviceInfo extends VaultMember {
  /** Computed here from the public key, so that it is not the site's word. */
  fingerprint: string;
}

export const withFingerprint = async (member: VaultMember): Promise<VaultDeviceInfo> => ({
  ...member,
  fingerprint: await fingerprint(member.public_key),
});

export async function vaultDevices(): Promise<VaultDeviceInfo[]> {
  return Promise.all((await listMembers(session())).map(withFingerprint));
}

/** What to call those who can read a collection. Where two would have one name, each comes with its id. */
export function readerNames(readers: readonly VaultReader[], here: string | null): string[] {
  const names = readers.map(({ id, kind, device_name }) =>
    kind === "owner" ? "the owner key" : id === here ? "this computer" : (device_name ?? id),
  );
  const isShared = (name: string) => names.indexOf(name) !== names.lastIndexOf(name);
  return names.map((name, n) => (isShared(name) ? `${name} (${readers[n]!.id})` : name));
}

/** The one computer that is called so, by its name or by one of its ids. */
export async function findDevice(s: Session, who: string): Promise<VaultMember> {
  const live = (await listMembers(s)).filter((m) => m.revoked_at === null && m.kind === "device");
  const hits = live.filter((m) => m.id === who || m.device_id === who || m.device_name === who);
  if (hits.length > 1)
    throw new CommandError(
      `"${who}" matches ${hits.length} devices. Use the member id: ${hits.map((m) => `${m.id} (${m.device_name ?? m.device_id})`).join(", ")}.`,
      "ambiguous",
    );
  if (!hits[0])
    throw new CommandError(
      `No device with a vault key is named "${who}". \`rolltop vault devices\` lists them; the device itself runs \`rolltop vault key\` first.`,
      "unknown_member",
    );
  return hits[0];
}

/** The owner as one of those who can read a collection. */
export const ownerAsReader = ({ member_id, public_key }: Pick<VaultOwner, "member_id" | "public_key">): KeyHolder => ({
  id: member_id,
  kind: "owner",
  device_name: null,
  public_key,
});

export async function findOwner(s: Session): Promise<VaultOwner | undefined> {
  try {
    return await signedJson<VaultOwner>(s, "GET", "/api/v1/vault/owner");
  } catch (e) {
    if (e instanceof CommandError && e.code === "no_owner") return undefined;
    throw e;
  }
}

export async function requireOwner(s: Session): Promise<VaultOwner> {
  const owner = await findOwner(s);
  if (!owner)
    throw new CommandError(
      "The vault has no owner key yet. Run `rolltop vault init` once (it prints the recovery key).",
      "no_owner",
    );
  return owner;
}
