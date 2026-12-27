import { join } from "node:path";
import type { VaultReader } from "@rolltop/shared";
import type { Session } from "../client.ts";
import { fingerprint } from "../crypto.ts";
import { CommandError } from "../error.ts";
import { alone } from "../lock.ts";
import { loadConfig, profileDir, readJson, writeJson } from "../profile.ts";

/**
 * The public keys of the owner and of other computers. The key of a collection is wrapped for them, and it is the site that
 * names them: one that somebody else has taken over could name a key of its own. So a key is noted here when something is
 * first wrapped for it, and nothing goes to another one that the site names later. Only `rolltop vault grant` takes a new
 * one, as a person compares its fingerprint for that.
 */

/** Whoever something is wrapped for. */
export type KeyHolder = VaultReader & { public_key: string };

const notesFile = () => join(profileDir(), "vault-known-keys.json");

const readNotes = (): Record<string, string> =>
  readJson<Record<string, string>>(
    notesFile(),
    (keys) => Object.values(keys).every((key) => typeof key === "string"),
    "delete it: the keys are noted again when they are next used. Compare their fingerprints then.",
  ) ?? {};

/** One command at a time changes the notes. */
export const aloneWithNotes = (change: () => void | Promise<void>): Promise<void> =>
  alone(join(profileDir(), "vault-known-keys.lock"), change);

/**
 * There is one owner, whatever id the site gives it. The host is the one that this computer goes by now: the site may have
 * moved since the session began (moved.ts).
 */
function nameIn({ config }: Session, { id, kind }: VaultReader): string {
  const now = loadConfig();
  const { host } = now?.device_id === config.device_id ? now : config;
  return `${host} ${kind === "owner" ? kind : id}`;
}

/**
 * What is known of a site at one host is known of it at another. Without this every key would be a new one there, and one that
 * was swapped meanwhile would be taken. What was noted at the first one counts, as it is the one that was used last. For
 * whoever is aloneWithNotes().
 */
export function carryNotes(from: string, to: string): void {
  const notes = readNotes();
  const carried = Object.entries(notes)
    .filter(([name]) => name.startsWith(`${from} `))
    .map(([name, key]) => [to + name.slice(from.length), key]);
  if (carried.length) writeJson(notesFile(), { ...notes, ...Object.fromEntries(carried) });
}

/** Notes the keys that something was wrapped for. */
export const noteKeys = (s: Session, holders: readonly KeyHolder[]): Promise<void> =>
  aloneWithNotes(() => {
    const keys = holders.map((holder) => [nameIn(s, holder), holder.public_key]);
    writeJson(notesFile(), { ...readNotes(), ...Object.fromEntries(keys) });
  });

/** The fingerprint of a key, for people to compare, or an error when this computer knows another one of the same holder. */
export async function knownFingerprint(s: Session, holder: KeyHolder, name: string): Promise<string> {
  const known = readNotes()[nameIn(s, holder)];
  const now = await fingerprint(holder.public_key);
  if (known === undefined) return `fingerprint ${now}, first seen here`;
  if (known === holder.public_key) return `fingerprint ${now}`;
  const otherwise =
    holder.kind === "owner"
      ? `The owner's key never changes, unless the vault was begun anew. Only if the user says that it was, delete ${notesFile()}.`
      : `If \`rolltop vault key\` shows the new digits on that computer, let it in again with \`rolltop vault grant <collection> ${holder.id}\`.`;
  throw new CommandError(
    `The site names another key for ${name} than this computer knows: its fingerprint is ${now}, and was ${await fingerprint(known)}. Nothing was given to it. ${otherwise} Otherwise somebody may have changed the site's database: put nothing into the vault until that is clear.`,
    "key_changed",
  );
}
