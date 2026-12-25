/** What other files know of the vault under the name of the file where it was. New code takes it from vault/. */
export { type GrantResult, vaultCollections, vaultCreate, vaultGrant } from "./vault/collections.ts";
export { type DeviceKeyInfo, vaultKey } from "./vault/device-key.ts";
export { type VaultDeviceInfo, vaultDevices } from "./vault/members.ts";
export { type InitResult, type RecoverResult, vaultInit, vaultRecover } from "./vault/owner.ts";
export { type RevokeResult, type RotateResult, vaultRevoke, vaultRotate } from "./vault/rotation.ts";
export {
  type PutResult,
  type VaultSecretDetail,
  vaultDestroy,
  vaultLedger,
  vaultPut,
  vaultSecret,
  vaultSecrets,
} from "./vault/secrets.ts";
export { type UseResult, type ValueSink, vaultUse } from "./vault/use.ts";
export { type ValueSource, withoutNewline } from "./vault/value.ts";
export { ALLOWED_COMMANDS } from "./vault-command.ts";
