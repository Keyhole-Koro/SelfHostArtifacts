import {
  formatVaultTarget,
  leavesPlaintext,
  parseVaultTarget,
  type VaultTarget,
  type VaultTargetSpec,
  type vaultDeliveryCreateSchema,
} from "@artifact/shared";
import type { z } from "zod";
import { type Session, session, signedJson } from "../client.ts";
import { ArtifactError } from "../error.ts";
import { destinationOf } from "./destinations/kinds.ts";
import { secretPath } from "./names.ts";
import { isPlaintextTarget, notePlaintext } from "./plaintext.ts";

/**
 * Where the value of a secret must go, as `<kind>://<address>`. The site keeps the addresses and what was delivered to
 * each, for every computer of the collection to see. It gets neither a value nor a login for a destination.
 */

const targetsPath = (collection: string, name: string) => `${secretPath(collection, name)}/targets`;

export async function vaultTargets(collection: string, name: string): Promise<VaultTarget[]> {
  const { targets } = await signedJson<{ targets: VaultTarget[] }>(session(), "GET", targetsPath(collection, name));
  return targets;
}

/** Takes an address apart that somebody wrote, and says what is wrong with it. */
export function parseTarget(address: string): VaultTargetSpec {
  try {
    return parseVaultTarget(address);
  } catch (e) {
    throw new ArtifactError((e as Error).message, "bad_target");
  }
}

/** Checks the address here first, so that the message is immediate, then stores its canonical form. */
export async function vaultTargetAdd(
  collection: string,
  name: string,
  address: string,
  options: { plaintextOk?: boolean } = {},
): Promise<VaultTarget> {
  const spec = parseTarget(address);
  const canonical = formatVaultTarget(spec);
  destinationOf(spec.kind).check?.(spec);
  if (leavesPlaintext(spec) && !options.plaintextOk)
    throw new ArtifactError(
      `${canonical} leaves a plaintext copy on this computer. Add it with --plaintext-ok if that is intended.`,
      "plaintext_required",
    );
  const target = await signedJson<VaultTarget>(session(), "POST", targetsPath(collection, name), {
    address: canonical,
    plaintext_ok: options.plaintextOk || undefined,
  });
  if (leavesPlaintext(spec)) notePlaintext(collection, name, canonical, true);
  return target;
}

/** Takes a target away. What was delivered there stays there. */
export async function vaultTargetRemove(
  collection: string,
  name: string,
  addressOrId: string,
): Promise<{ removed: boolean; address: string }> {
  const targets = await vaultTargets(collection, name);
  const wanted = asStored(addressOrId.trim());
  const target = targets.find((t) => t.id === wanted || t.address === wanted);
  if (!target)
    throw new ArtifactError(
      `"${addressOrId}" is not a target of ${collection}/${name}. \`artifact vault target list ${collection} ${name}\` shows them.`,
      "not_found",
    );
  const path = `${targetsPath(collection, name)}/${target.id}`;
  const { removed } = await signedJson<{ removed: boolean }>(session(), "DELETE", path);
  if (isPlaintextTarget(target.address)) notePlaintext(collection, name, asStored(target.address), false);
  return { removed, address: target.address };
}

/** An address in the one form that is stored, however it was written. An id stays as it is. */
function asStored(addressOrId: string): string {
  try {
    return formatVaultTarget(parseVaultTarget(addressOrId));
  } catch {
    return addressOrId;
  }
}

/** How a delivery went, for the site to keep. Nothing in it may hold the value. */
export type Delivery = z.infer<typeof vaultDeliveryCreateSchema>;

export async function recordDelivery(
  s: Session,
  collection: string,
  name: string,
  targetId: string,
  delivery: Delivery,
): Promise<void> {
  await signedJson(s, "POST", `${targetsPath(collection, name)}/${targetId}/deliveries`, delivery);
}
