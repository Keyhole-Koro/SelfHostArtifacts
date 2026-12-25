/** What other files know of deliveries under the name of the file where it was. New code takes it from vault/. */
export { type ImportResult, vaultImport } from "./vault/import.ts";
export { isPlaintextTarget } from "./vault/plaintext.ts";
export {
  formatPush,
  type PushAction,
  type PushItem,
  type PushOptions,
  type PushResult,
  vaultPush,
} from "./vault/push.ts";
export { formatStatus, vaultStatus, vaultStatusAll } from "./vault/status.ts";
export { vaultTargetAdd, vaultTargetRemove, vaultTargets } from "./vault/targets.ts";
