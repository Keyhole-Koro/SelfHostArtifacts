/** What cli.ts and mcp.ts know of the vault, under the name of the file where it was. New code takes it from vault/. */
export { vaultCollections, vaultCreate, vaultGrant } from "./vault/collections.ts";
export { vaultKey } from "./vault/device-key.ts";
export { vaultDevices } from "./vault/members.ts";
export { vaultInit, vaultRecover } from "./vault/owner.ts";
export { vaultRevoke, vaultRotate } from "./vault/rotation.ts";
export { vaultDestroy, vaultLedger, vaultPut, vaultSecret, vaultSecrets } from "./vault/secrets.ts";
export { type ValueSink, vaultUse } from "./vault/use.ts";
export { type ValueSource, withoutNewline } from "./vault/value.ts";
export { ALLOWED_COMMANDS } from "./vault-command.ts";
