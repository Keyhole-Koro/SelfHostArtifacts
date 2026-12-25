import { readFileSync } from "node:fs";
import { join } from "node:path";
import { formatVaultTarget, leavesPlaintext, parseVaultTarget, type VaultTargetSpec } from "@artifact/shared";
import { profileDir, writePrivateFile } from "../profile.ts";
import { shellQuote } from "./shell-quote.ts";

/**
 * An env file target writes the value in plaintext on this computer, where the agent and anything
 * running as the user can read it. So this computer writes one only after a person added it here with
 * `artifact vault target add … --plaintext-ok`, which notes it in the profile directory. Addresses on
 * the site are not signed: one that comes only from there (added on another computer, or by a
 * Worker that was taken over) writes nothing until confirmed here. The MCP tools never add one.
 */

const notesFile = () => join(profileDir(), "vault-plaintext-targets.json");

/** The confirmed addresses of each `<collection>/<name>`. What is not as it is written here confirms nothing. */
function readNotes(): Record<string, string[]> {
  const isList = (addresses: unknown) => Array.isArray(addresses) && addresses.every((a) => typeof a === "string");
  try {
    const notes: Record<string, unknown> = JSON.parse(readFileSync(notesFile(), "utf8"));
    return Object.fromEntries(Object.entries(notes).filter((note): note is [string, string[]] => isList(note[1])));
  } catch {
    return {};
  }
}

/** Notes that a person wants the value of this secret at this address, or that they no longer do. */
export function notePlaintext(collection: string, name: string, address: string, wanted: boolean): void {
  const notes = readNotes();
  const key = `${collection.trim()}/${name.trim()}`;
  const addresses = (notes[key] ?? []).filter((a) => a !== address);
  if (wanted) addresses.push(address);
  if (addresses.length) notes[key] = addresses;
  else delete notes[key];
  writePrivateFile(notesFile(), `${JSON.stringify(notes, null, 2)}\n`);
}

/** The address taken apart when it leads to a file here; nothing when it leads elsewhere or is no address. */
function plaintextTarget(address: string): VaultTargetSpec | undefined {
  try {
    const spec = parseVaultTarget(address);
    return leavesPlaintext(spec) ? spec : undefined;
  } catch {
    return undefined;
  }
}

/** True for an address that would leave a plaintext copy on this computer (envfile://). */
export const isPlaintextTarget = (address: string): boolean => plaintextTarget(address) !== undefined;

/** Why the value must not be written to this address yet, or nothing when it may be. */
export function unconfirmedPlaintext(collection: string, name: string, address: string): string | undefined {
  const spec = plaintextTarget(address);
  if (!spec) return undefined;
  const canonical = formatVaultTarget(spec);
  if (readNotes()[`${collection}/${name}`]?.includes(canonical)) return undefined;
  const target = [collection, name, canonical].map(shellQuote).join(" ");
  return (
    "not confirmed on this computer, so nothing was written (it would leave a plaintext copy here). If you added it, on another computer or here with 0.10.0 or earlier, " +
    `confirm it here with \`artifact vault target add ${target} --plaintext-ok\`; ` +
    `if nobody did, remove it with \`artifact vault target remove ${target}\``
  );
}
