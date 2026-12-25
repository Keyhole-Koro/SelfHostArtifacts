import { readFileSync } from "node:fs";
import { buffer } from "node:stream/consumers";
import { command, operation } from "../operation.ts";
import { flag, value } from "../options.ts";
import { vaultKey } from "./device-key.ts";
import { vaultDevices } from "./members.ts";
import { vaultInit, vaultRecover } from "./owner.ts";

export const init = command({
  name: "vault init",
  help: "  artifact vault init               Make this computer's key and the owner key; prints the recovery key once",
  run: () => vaultInit(),
  text: (r) => {
    const device = `This computer: member ${r.device.member_id}, key fingerprint ${r.device.fingerprint} (kept in the ${r.device.store === "keyring" ? "OS keyring" : "profile directory"}).`;
    return r.owner_existed
      ? `${device}\nThe vault already had an owner key; nothing else to do.`
      : `${device}\n\nRecovery key (shown only now; put it in a password manager or on paper — without it, losing every computer loses every secret):\n\n  ${r.recovery_key}\n`;
  },
});

export const key = command({
  name: "vault key",
  help: `  artifact vault key [--replace]    Make (if needed) and show this computer's key fingerprint. --replace makes a new
                                    key, which opens no collection until each is granted or recovered again`,
  options: { replace: flag },
  run: ({ options: { replace } }) => vaultKey({ replace }),
  text: (r, { options: { replace } }) => {
    const made = `\nThe key is new and opens nothing yet: run \`artifact vault grant <collection> ${r.member_id}\` on a computer that can open the collection, for each of them, or \`artifact vault recover\` here.`;
    return `This computer: member ${r.member_id}, key fingerprint ${r.fingerprint} (${r.store === "keyring" ? "OS keyring" : "file in the profile directory"}).${replace ? made : ""}`;
  },
});

export const devices = operation({
  name: "vault devices",
  command: {
    help: "  artifact vault devices            Computers with a vault key, with fingerprints",
    input: () => ({}),
  },
  tool: {
    title: "Computers with a vault key",
    description:
      "Lists the computers (devices) that have a vault key, with each key's 12-digit fingerprint, and the owner key. Use it to find the device to pass to vault_grant.",
    annotations: { readOnlyHint: true },
    input: () => ({}),
  },
  run: () => vaultDevices(),
  text: {
    person: (r) =>
      r
        .map(
          (m) =>
            `${m.id}  ${m.kind === "owner" ? "owner" : (m.device_name ?? m.device_id ?? "")}${m.revoked_at ? "  (revoked)" : ""}  ${m.fingerprint}`,
        )
        .join("\n") || "No vault keys yet. Run `artifact vault init`.",
    agent: (r) =>
      r
        .map(
          (m) =>
            `${m.id}: ${m.kind === "owner" ? "owner key" : (m.device_name ?? m.device_id ?? "device")}${m.revoked_at ? " (revoked)" : ""} — fingerprint ${m.fingerprint}`,
        )
        .join("\n") || "No vault keys yet. The user runs `artifact vault init` once.",
  },
});

export const recover = command({
  name: "vault recover",
  help: `  artifact vault recover (--recovery-key <k> | --recovery-key-file <f>)
                                    With the recovery key, let this computer read every collection`,
  usage: "vault recover --recovery-key <key> (or --recovery-key-file <file>, or the key on standard input)",
  options: { "recovery-key": value, "recovery-key-file": value },
  run: async ({ options: o, usage }) => {
    const file = o["recovery-key-file"];
    let recoveryKey = o["recovery-key"];
    if (!recoveryKey && file) recoveryKey = readFileSync(file, "utf8").trim();
    if (!recoveryKey && !process.stdin.isTTY) recoveryKey = (await buffer(process.stdin)).toString("utf8").trim();
    if (!recoveryKey) throw usage();
    return vaultRecover(recoveryKey);
  },
  text: (r) =>
    r.collections.length
      ? `This computer can now open: ${r.collections.join(", ")}.`
      : "This computer could already open every collection.",
});
