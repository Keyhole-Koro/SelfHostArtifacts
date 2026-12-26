import type { VaultCollectionSummary } from "@rolltop/shared";
import { plural } from "../format.ts";
import { command, operation } from "../operation.ts";
import { vaultCollections, vaultCreate, vaultGrant } from "./collections.ts";
import { readerNames } from "./members.ts";
import { vaultRevoke, vaultRotate } from "./rotation.ts";
import { vaultSecrets } from "./secrets.ts";

const canRead = (names: readonly string[]) => `Who can read it: ${names.join(", ")}`;

/** By name, so that the owner sees who should not be there. A site from before 1.0 only counts them. */
const readersOf = ({ members, readers }: VaultCollectionSummary, here: string | null) =>
  readers ? `readers: ${readerNames(readers, here).join(", ")}` : plural(members, "reader");

export const create = operation({
  name: "vault create",
  command: {
    help: "  rolltop vault create <collection>",
    words: [1, 1],
    usage: "vault create <collection>",
    input: ({ words: [name] }) => ({ name }),
  },
  tool: {
    title: "Create a vault collection",
    description:
      "Make a collection (a group of secrets with the same readers, e.g. one per project and environment). This computer and the owner key can open it.",
    input: (z) => ({ name: z.string().describe("Letters, digits, - _ . — e.g. harbor-stg") }),
  },
  run: ({ name }) => vaultCreate(name),
  text: {
    person: (r) =>
      `Created collection ${r.name}. This computer and the owner key (${r.owner_key}) can open it; \`rolltop vault grant ${r.name} <device>\` adds another computer.`,
    agent: (r) =>
      `Created collection ${r.name}. Readers: this computer and the owner key (${r.owner_key}). vault_grant adds another computer.`,
  },
});

export const list = operation({
  name: "vault list",
  command: {
    help: "  rolltop vault list [collection]   Collections, or the secrets of one (names and the ledger, never values)",
    words: [0, 1],
    input: ({ words: [collection] }) => ({ collection }),
  },
  tool: {
    title: "List vault collections, or the secrets of one",
    description:
      "The vault keeps secrets (API keys, passwords) encrypted so that only this computer's key and the owner's key can open them. " +
      "Without `collection`, lists the collections and whether this computer can read each. With it, lists that collection's " +
      "secrets: names, descriptions, what uses them, and versions. Values are never returned.",
    annotations: { readOnlyHint: true },
    input: (z) => ({ collection: z.string().optional().describe("A collection name, e.g. harbor-prod") }),
  },
  run: async ({ collection }) => (collection ? vaultSecrets(collection) : vaultCollections()),
  text: {
    person: (r) =>
      "secrets" in r
        ? r.secrets
            .map(
              (x) =>
                `${x.name}  v${x.current_version}  ${x.updated_at.slice(0, 10)}  ${x.description ?? ""}${x.used_by ? `  [${x.used_by}]` : ""}`,
            )
            .join("\n") || `${r.collection} has no secrets yet.`
        : r.collections
            .map(
              (x) =>
                `${x.name}  ${plural(x.secrets, "secret")}  ${x.readable ? "readable here" : "not readable here"}  ${readersOf(x, r.member_id)}`,
            )
            .join("\n") || "No collections yet. `rolltop vault create <name>` makes one.",
    agent: (r) =>
      "secrets" in r
        ? r.secrets
            .map(
              (x) =>
                `${x.name} (v${x.current_version}, ${x.updated_at.slice(0, 10)})${x.description ? `: ${x.description}` : ""}${x.used_by ? ` — used by ${x.used_by}` : ""}`,
            )
            .join("\n") || `${r.collection} has no secrets yet.`
        : r.collections
            .map(
              (x) =>
                `${x.name}: ${plural(x.secrets, "secret")}, ${x.readable ? "readable on this computer" : "NOT readable on this computer"}, ${readersOf(x, r.member_id)}`,
            )
            .join("\n") ||
          "No collections yet. vault_create makes one (the user runs `rolltop vault init` first, once).",
  },
});

export const grant = operation({
  name: "vault grant",
  command: {
    help: "  rolltop vault grant <collection> <device>            Let another computer read (compare its fingerprint first)",
    words: [2, 2],
    usage: "vault grant <collection> <device name | member id>",
    input: ({ words: [collection, device] }) => ({ collection, device }),
  },
  tool: {
    title: "Let another computer read a collection",
    description:
      "Wrap the collection key for another computer that already has a vault key (it ran `rolltop vault key`). Before calling this, " +
      "the user should compare the fingerprint shown by vault_devices with `rolltop vault key` on that computer, so a key swapped on the server is noticed.",
    input: (z) => ({
      collection: z.string(),
      device: z.string().describe("The device's name or vault member id (from vault_devices)"),
    }),
  },
  run: ({ collection, device }) => vaultGrant(collection, device),
  text: (r) =>
    `${r.member.device_name ?? r.member.id} can now open ${r.collection}. Its key fingerprint is ${r.member.fingerprint}; \`rolltop vault key\` on that computer must show the same digits.`,
});

export const revoke = command({
  name: "vault revoke",
  help: "  rolltop vault revoke <collection> <device>           Take that away and replace the collection key",
  words: [2, 2],
  usage: "vault revoke <collection> <device name | member id>",
  run: ({ words: [collection, device] }) => vaultRevoke(collection, device),
  text: (r) =>
    `${r.removed ? "Removed" : "There was no grant for"} ${r.member} on ${r.collection}, and replaced the collection key (version ${r.key_version}, ${plural(r.versions, "secret version")} re-wrapped). ${canRead(r.readers)}. Values that computer could read should be changed too.`,
});

export const rotate = command({
  name: "vault rotate",
  help: "  rolltop vault rotate <collection>                    Replace the collection key (after a device was lost)",
  words: [1, 1],
  usage: "vault rotate <collection>",
  run: ({ words: [collection] }) => vaultRotate(collection),
  text: (r) =>
    `Replaced the key of ${r.collection} (version ${r.key_version}, ${plural(r.versions, "secret version")} re-wrapped). ${canRead(r.readers)}. \`rolltop vault revoke ${r.collection} <device>\` shuts out one that should not.`,
});
