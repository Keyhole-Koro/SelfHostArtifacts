import {
  parseVaultTarget,
  targetIsStale,
  VAULT_TARGET_KINDS,
  type VaultSecretStatus,
  type VaultStatusResponse,
  type VaultTarget,
  type VaultTargetKind,
} from "@artifact/shared";
import { type Session, session } from "../client.ts";
import { ArtifactError } from "../error.ts";
import { containsValue, WITHHELD } from "../vault-command.ts";
import type { Delivered } from "./destinations/destination.ts";
import { destinationOf } from "./destinations/kinds.ts";
import { unconfirmedPlaintext } from "./plaintext.ts";
import { type OpenedSecret, openSecret } from "./secrets.ts";
import { toTheMinute, vaultStatus } from "./status.ts";
import { type Delivery, recordDelivery } from "./targets.ts";

/**
 * Delivery (`artifact vault push`): each secret's targets say where its value must go; this computer opens the value,
 * hands it to each destination that is behind, and records on the site what it delivered. Design: docs/design.md,
 * "vault push".
 */

export interface PushOptions {
  /** One secret; every secret of the collection by default. */
  name?: string;
  /** Show what would be delivered, open nothing. */
  dryRun?: boolean;
  /** Deliver even where the record says the current version arrived. */
  force?: boolean;
  /** Only these kinds, each of which some target must have: a name that matches nothing is a mistake, not a push with nothing to do. */
  only?: string[];
  /** Read back where possible (Secret Manager). Default true. */
  verify?: boolean;
}

export type PushAction = "skipped" | "planned" | "delivered" | "failed";

export interface PushItem {
  secret: string;
  version: number;
  target: string;
  kind: VaultTargetKind;
  action: PushAction;
  /** Why it was skipped, or what the destination said. Never a value. */
  detail: string;
}

export interface PushResult {
  collection: string;
  dry_run: boolean;
  items: PushItem[];
  counts: Record<PushAction, number>;
}

export async function vaultPush(collectionName: string, options: PushOptions = {}): Promise<PushResult> {
  const { only, dryRun = false, force = false, verify = true } = options;
  const unknown = only?.find((kind) => !(VAULT_TARGET_KINDS as readonly string[]).includes(kind));
  if (unknown !== undefined)
    throw new ArtifactError(
      `"${unknown}" is not a kind of target. The kinds are ${VAULT_TARGET_KINDS.join(", ")}.`,
      "bad_args",
    );
  const s = session();
  const status = await vaultStatus(collectionName);
  const { collection } = status;
  const items: PushItem[] = [];
  for (const secret of secretsToPush(status, options)) {
    let opened: OpenedSecret | undefined; // once, by the first target that needs it
    const open = async () => (opened ??= await openSecret(s, collection, secret.name));
    for (const target of secret.targets) {
      if (only && !only.includes(target.kind)) continue;
      const item = plan(collection, secret, target, force);
      if (dryRun || item.action === "skipped") items.push(item);
      else items.push(await deliver(s, collection, target.id, item, open, verify));
    }
  }
  const counts: Record<PushAction, number> = { skipped: 0, planned: 0, delivered: 0, failed: 0 };
  for (const { action } of items) counts[action]++;
  return { collection, dry_run: dryRun, items, counts };
}

function secretsToPush(status: VaultStatusResponse, { name, only }: PushOptions): VaultSecretStatus[] {
  const secrets = name ? status.secrets.filter((secret) => secret.name === name) : status.secrets;
  if (name && !secrets.length) throw new ArtifactError(`"${name}" is not in ${status.collection}.`, "not_found");
  const kinds = new Set<string>(secrets.flatMap((secret) => secret.targets.map((target) => target.kind)));
  const nowhere = only?.find((kind) => !kinds.has(kind));
  if (nowhere)
    throw new ArtifactError(
      `No target of ${status.collection}${name ? `/${name}` : ""} is ${nowhere}://…, so nothing was delivered. ${kinds.size ? `There are: ${[...kinds].join(", ")}` : "It has no targets yet"}.`,
      "not_found",
    );
  return secrets;
}

/** What there is to do for a target: nothing when it has the current version, unless `force`. */
function plan(collection: string, secret: VaultSecretStatus, target: VaultTarget, force: boolean): PushItem {
  const { delivered, address, kind } = target;
  const version = secret.current_version;
  const item = { secret: secret.name, version, target: address, kind };
  if (delivered && !force && !targetIsStale(target, version)) {
    const detail = `v${delivered.version} already delivered ${toTheMinute(delivered.delivered_at)}`;
    return { ...item, action: "skipped", detail };
  }
  const change = delivered ? `v${delivered.version} → v${version}` : "never delivered";
  const unconfirmed = unconfirmedPlaintext(collection, secret.name, address);
  return { ...item, action: "planned", detail: unconfirmed ? `${change}; ${unconfirmed}` : change };
}

/** Does what is planned for a target, and records there how it went. What goes wrong is told and stops nothing else. */
async function deliver(
  s: Session,
  collection: string,
  targetId: string,
  item: PushItem,
  open: () => Promise<OpenedSecret>,
  verify: boolean,
): Promise<PushItem> {
  let opened: OpenedSecret | undefined;
  // What a tool said goes back to the caller and into the site's record: never with the value in it.
  const shown = (text: string) => (opened && containsValue(text, opened.value) ? WITHHELD : text);
  const reason = (e: unknown) => shown(e instanceof Error ? e.message : String(e));
  const record = (delivery: Delivery) => recordDelivery(s, collection, item.secret, targetId, delivery);

  let delivered: Delivered;
  try {
    const unconfirmed = unconfirmedPlaintext(collection, item.secret, item.target);
    if (unconfirmed) throw new ArtifactError(unconfirmed, "not_confirmed");
    opened = await open();
    const spec = parseVaultTarget(item.target);
    delivered = await destinationOf(spec.kind).deliver(spec, opened.value, verify);
  } catch (e) {
    const detail = reason(e);
    const version = opened?.version ?? item.version;
    await record({ version, result: "failed", note: detail.slice(0, 500) }).catch(() => undefined);
    return { ...item, action: "failed", detail };
  }

  const { version } = opened;
  const { verified } = delivered;
  const remote_ref = delivered.remoteRef && shown(delivered.remoteRef);
  const note = delivered.note && shown(delivered.note);
  const detail = [remote_ref, verified && "verified", note].filter(Boolean).join(", ") || "delivered";
  try {
    await record({ version, result: "delivered", remote_ref, verified: verified || undefined, note });
  } catch (e) {
    // It is there all the same, so nothing is recorded as failed.
    const unrecorded = `${detail}, but the site did not take the record of it: ${reason(e)} The next push delivers it again.`;
    return { ...item, version, action: "failed", detail: unrecorded };
  }
  return { ...item, version, action: "delivered", detail };
}

const MARKS: Record<PushAction, string> = { skipped: "·", planned: "→", delivered: "✓", failed: "✗" };

/** `toDeliver`: what whoever reads a plan can do to have it carried out. An agent has no --dry-run to leave out. */
export function formatPush(
  { items, counts, dry_run }: PushResult,
  toDeliver = "Run without --dry-run to deliver.",
): string {
  const lines = items.map((i) => `${MARKS[i.action]} ${i.secret} v${i.version} → ${i.target}: ${i.detail}`);
  const summary = dry_run
    ? `${counts.planned} to deliver, ${counts.skipped} up to date. ${toDeliver}`
    : `${counts.delivered} delivered, ${counts.failed} failed, ${counts.skipped} up to date.`;
  return [...lines, summary].join("\n");
}
