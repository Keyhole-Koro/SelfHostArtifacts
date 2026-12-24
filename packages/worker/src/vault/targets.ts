import {
  formatVaultTarget,
  leavesPlaintext,
  parseVaultTarget,
  type VaultDelivery,
  type VaultDeliveryCreate,
  type VaultStatusResponse,
  type VaultTarget,
  type VaultTargetCreate,
  type VaultTargetSpec,
} from "@artifact/shared";
import { Refusal } from "../core/refusal.ts";
import type { Reader, Work } from "../core/work.ts";
import type { Opened } from "./collections.ts";
import { auditSecret, secretNamed } from "./secrets.ts";
import { listSecrets, secretByName } from "./store/secrets.ts";
import {
  insertDelivery,
  insertTarget,
  removeTarget,
  type TargetRow,
  targetByAddress,
  targetById,
  targetsOfCollection,
  targetsOfSecret,
} from "./store/targets.ts";

/**
 * Where the value of a secret has to be, such as a Secret Manager or a file, and which version was delivered there. The
 * site only keeps the record: a computer that can open the value delivers it (`artifact vault push`) and tells the site.
 */

const newest = (json: string | null): VaultDelivery | null => json && JSON.parse(json);

const targetView = (row: TargetRow): VaultTarget => ({
  id: row.id,
  kind: row.kind,
  address: row.address,
  plaintext_ok: row.plaintext_ok === 1,
  added_by: row.added_by,
  added_at: row.added_at,
  removed_at: row.removed_at,
  latest: newest(row.latest),
  delivered: newest(row.delivered),
});

/** Every secret of the collection with its targets: what `vault status` shows and `vault push` goes by. */
export async function describeStatus({ db }: Reader, { collection }: Opened): Promise<VaultStatusResponse> {
  const [secrets, targets] = await Promise.all([
    listSecrets(db, collection.id),
    targetsOfCollection(db, collection.id),
  ]);
  return {
    collection: collection.name,
    key_version: collection.key_version,
    secrets: secrets.map(({ name, description, used_by, current_version, updated_at }) => ({
      name,
      description,
      used_by,
      current_version,
      updated_at,
      targets: targets.filter((target) => target.secret_name === name).map(targetView),
    })),
  };
}

export async function describeTargets(work: Reader, opened: Opened, name: string): Promise<VaultTarget[]> {
  const secret = await secretNamed(work, opened, name);
  return (await targetsOfSecret(work.db, secret.id)).map(targetView);
}

/** Adds a target, or finds the one with this address. */
export async function addTarget(
  work: Work,
  { collection, caller }: Opened,
  name: string,
  asked: VaultTargetCreate,
): Promise<{ target: VaultTarget; created: boolean }> {
  const secret = await secretByName(work.db, collection.id, name);
  if (!secret) throw new Refusal(404, "not_found", `"${name}" is not in "${collection.name}". Put a value first.`);
  const spec = targetSpec(asked.address);
  if (leavesPlaintext(spec) && !asked.plaintext_ok)
    throw new Refusal(
      400,
      "plaintext_required",
      "An envfile target leaves a plaintext copy on the device. Add it with --plaintext-ok if that is intended.",
    );
  const { kind } = spec;
  const address = formatVaultTarget(spec);
  const known = await targetByAddress(work.db, secret.id, address);
  if (known) return { target: targetView(known), created: false };
  await insertTarget(work.db, {
    secret_id: secret.id,
    kind,
    address,
    plaintext_ok: asked.plaintext_ok ? 1 : 0,
    added_by: caller.device_id,
    added_at: new Date().toISOString(),
  });
  await auditSecret(work, "vault.target_add", collection, secret, { kind, address });
  return { target: targetView((await targetByAddress(work.db, secret.id, address))!), created: true };
}

function targetSpec(address: string): VaultTargetSpec {
  try {
    return parseVaultTarget(address);
  } catch (error) {
    throw new Refusal(400, "bad_target", (error as Error).message);
  }
}

export async function targetNamed(work: Reader, opened: Opened, name: string, id: string): Promise<TargetRow> {
  const secret = await secretNamed(work, opened, name);
  const target = await targetById(work.db, id);
  if (target?.secret_id === secret.id) return target;
  throw new Refusal(404, "not_found", "No delivery target has this id on this secret.");
}

const secretOf = (target: TargetRow) => ({ id: target.secret_id, name: target.secret_name });

/** False when it was removed before. */
export async function dropTarget(work: Work, { collection }: Opened, target: TargetRow): Promise<boolean> {
  const { id, address } = target;
  const removed = await removeTarget(work.db, id, new Date().toISOString());
  if (removed) await auditSecret(work, "vault.target_remove", collection, secretOf(target), { address });
  return removed;
}

/** Writes down what a computer delivered, or could not deliver. */
export async function recordDelivery(
  work: Work,
  { collection, caller }: Opened,
  target: TargetRow,
  { version, result, remote_ref, verified = false, note }: VaultDeliveryCreate,
): Promise<VaultTarget> {
  const now = new Date().toISOString();
  const recorded = await insertDelivery(work.db, target, {
    version,
    result,
    remote_ref: remote_ref ?? null,
    verified_at: verified && result === "delivered" ? now : null,
    delivered_at: now,
    delivered_by: caller.device_id,
    note: note ?? null,
  });
  if (!recorded) throw new Refusal(400, "bad_request", `"${target.secret_name}" has no version ${version}.`);
  const { kind, address } = target;
  await auditSecret(work, "vault.push", collection, secretOf(target), { kind, address, version, result, verified });
  return targetView((await targetById(work.db, target.id))!);
}
