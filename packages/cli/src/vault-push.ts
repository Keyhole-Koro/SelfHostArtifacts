import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  formatVaultTarget,
  leavesPlaintext,
  parseVaultTarget,
  targetIsStale,
  VAULT_TARGET_KINDS,
  type VaultStatusResponse,
  type VaultTarget,
  type VaultTargetKind,
  type VaultTargetSpec,
} from "@artifact/shared";
import { ArtifactError, type Session, session, signedJson } from "./client.ts";
import { profileDir, writePrivateFile } from "./profile.ts";
import { vaultCollections } from "./vault/collections.ts";
import { latestFromGcp } from "./vault/destinations/gcp.ts";
import { destinationOf } from "./vault/destinations/kinds.ts";
import { openSecret, type PutResult, vaultPut } from "./vault/secrets.ts";
import { containsValue, shellQuote, WITHHELD } from "./vault-command.ts";

/**
 * Delivery (`artifact vault push`): each secret's targets say where its value must go; this
 * device opens the value, hands it to the destination's own tool or API, and records what it
 * delivered. Values go only to a command's standard input, an HTTPS body or a 0600 file, never
 * to an argument, a log or a return value. Design: docs/design.md, "vault push".
 */

const secretPath = (collection: string, name: string) =>
  `/api/v1/vault/collections/${encodeURIComponent(collection)}/secrets/${encodeURIComponent(name)}`;

// ---- targets ----

export async function vaultTargets(collection: string, name: string): Promise<VaultTarget[]> {
  const r = await signedJson<{ targets: VaultTarget[] }>(session(), "GET", `${secretPath(collection, name)}/targets`);
  return r.targets;
}

/** Checks the address here first, so the message is immediate, then stores its canonical form. */
export async function vaultTargetAdd(
  collection: string,
  name: string,
  address: string,
  options: { plaintextOk?: boolean } = {},
): Promise<VaultTarget> {
  let spec: VaultTargetSpec;
  try {
    spec = parseVaultTarget(address);
  } catch (e) {
    throw new ArtifactError((e as Error).message, "bad_target");
  }
  destinationOf(spec.kind).check?.(spec);
  if (leavesPlaintext(spec) && !options.plaintextOk) {
    throw new ArtifactError(
      `${formatVaultTarget(spec)} leaves a plaintext copy on this computer. Add it with --plaintext-ok if that is intended.`,
      "plaintext_required",
    );
  }
  const target = await signedJson<VaultTarget>(session(), "POST", `${secretPath(collection, name)}/targets`, {
    address: formatVaultTarget(spec),
    ...(options.plaintextOk ? { plaintext_ok: true } : {}),
  });
  if (leavesPlaintext(spec)) notePlaintextTarget(collection, name, formatVaultTarget(spec), true);
  return target;
}

// ---- plaintext targets: written only where a person added them ----

/**
 * An envfile target writes the value in plaintext on this computer, where the agent and anything
 * running as the user can read it. So this computer writes one only after a person added it here with
 * `artifact vault target add … --plaintext-ok`, which notes it in the profile directory. Addresses on
 * the server are not signed: one that comes only from there (added on another computer, or by a
 * Worker that was taken over) writes nothing until confirmed here. The MCP tools never add one.
 */
const plaintextTargetsPath = () => join(profileDir(), "vault-plaintext-targets.json");

function plaintextTargets(): Record<string, string[]> {
  try {
    const parsed = JSON.parse(readFileSync(plaintextTargetsPath(), "utf8")) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, string[]>) : {};
  } catch {
    return {};
  }
}

function notePlaintextTarget(collection: string, name: string, address: string, keep: boolean): void {
  const all = plaintextTargets();
  const key = `${collection.trim()}/${name.trim()}`;
  const list = (Array.isArray(all[key]) ? all[key] : []).filter((a) => a !== address);
  if (keep) list.push(address);
  if (list.length) all[key] = list;
  else delete all[key];
  writePrivateFile(plaintextTargetsPath(), JSON.stringify(all, null, 2) + "\n");
}

/** True for an address that would leave a plaintext copy on this computer (envfile://). */
export function isPlaintextTarget(address: string): boolean {
  try {
    return leavesPlaintext(parseVaultTarget(address));
  } catch {
    return false;
  }
}

/** Why a plaintext target must not be written here yet, or nothing when it may be. */
function unconfirmedPlaintext(collection: string, name: string, address: string): string | undefined {
  let canonical: string;
  try {
    const spec = parseVaultTarget(address);
    if (!leavesPlaintext(spec)) return undefined;
    canonical = formatVaultTarget(spec);
  } catch {
    return undefined;
  }
  const confirmed = plaintextTargets()[`${collection}/${name}`];
  if (Array.isArray(confirmed) && confirmed.includes(canonical)) return undefined;
  return (
    "not confirmed on this computer, so nothing was written (it would leave a plaintext copy here). If you added it, on another computer or here with 0.10.0 or earlier, " +
    `confirm it here with \`artifact vault target add ${shellQuote(collection)} ${shellQuote(name)} ${shellQuote(canonical)} --plaintext-ok\`; ` +
    `if nobody did, remove it with \`artifact vault target remove ${shellQuote(collection)} ${shellQuote(name)} ${shellQuote(canonical)}\``
  );
}

export async function vaultTargetRemove(
  collection: string,
  name: string,
  addressOrId: string,
): Promise<{ removed: boolean; address: string }> {
  const targets = await vaultTargets(collection, name);
  const wanted = addressOrId.trim();
  let canonical = wanted;
  try {
    canonical = formatVaultTarget(parseVaultTarget(wanted));
  } catch {
    // an id, not an address
  }
  const target = targets.find((t) => t.id === wanted || t.address === canonical);
  if (!target)
    throw new ArtifactError(
      `"${addressOrId}" is not a target of ${collection}/${name}. \`artifact vault target list ${collection} ${name}\` shows them.`,
      "not_found",
    );
  const r = await signedJson<{ removed: boolean }>(
    session(),
    "DELETE",
    `${secretPath(collection, name)}/targets/${target.id}`,
  );
  if (isPlaintextTarget(target.address))
    notePlaintextTarget(collection, name, formatVaultTarget(parseVaultTarget(target.address)), false);
  return { removed: r.removed, address: target.address };
}

// ---- status ----

export async function vaultStatus(collection: string): Promise<VaultStatusResponse> {
  return signedJson<VaultStatusResponse>(
    session(),
    "GET",
    `/api/v1/vault/collections/${encodeURIComponent(collection)}/status`,
  );
}

/** Status of every collection this device can read. */
export async function vaultStatusAll(): Promise<VaultStatusResponse[]> {
  const { collections } = await vaultCollections();
  const out: VaultStatusResponse[] = [];
  for (const c of collections) if (c.readable) out.push(await vaultStatus(c.name));
  return out;
}

export type TargetState = "delivered" | "stale" | "never" | "failed";

/** What `status` shows for one target: delivered at the current version, behind, never delivered, or last try failed. */
export function targetState(target: VaultTarget, currentVersion: number): TargetState {
  if (target.delivered && target.delivered.version >= currentVersion) return "delivered";
  if (
    target.latest?.result === "failed" &&
    (!target.delivered || target.latest.delivered_at > target.delivered.delivered_at)
  )
    return "failed";
  return target.delivered ? "stale" : "never";
}

export function formatStatus(status: VaultStatusResponse): string {
  const lines: string[] = [];
  for (const s of status.secrets) {
    lines.push(
      `${s.name}  v${s.current_version}  ${s.updated_at.slice(0, 10)}${s.description ? `  ${s.description}` : ""}`,
    );
    if (!s.targets.length) lines.push("  (no delivery targets)");
    for (const t of s.targets) {
      const state = targetState(t, s.current_version);
      const when = t.delivered ? `${t.delivered.delivered_at.slice(0, 16).replace("T", " ")}` : "";
      const word = {
        delivered: `v${t.delivered?.version} delivered ${when}`,
        stale: `v${t.delivered?.version} STALE (push v${s.current_version})`,
        never: `NOT DELIVERED (push v${s.current_version})`,
        failed: `v${t.latest?.version} FAILED ${t.latest?.delivered_at.slice(0, 16).replace("T", " ") ?? ""}`,
      }[state];
      lines.push(`  ${t.address}  ${word}${t.plaintext_ok ? "  [plaintext]" : ""}`);
    }
  }
  return lines.join("\n") || `${status.collection} has no secrets yet.`;
}

// ---- push ----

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

function whySkipped(target: VaultTarget): string {
  return `v${target.delivered?.version} already delivered ${target.delivered?.delivered_at.slice(0, 16).replace("T", " ")}`;
}

export async function vaultPush(collection: string, options: PushOptions = {}): Promise<PushResult> {
  const unknown = options.only?.find((kind) => !(VAULT_TARGET_KINDS as readonly string[]).includes(kind));
  if (unknown !== undefined)
    throw new ArtifactError(
      `"${unknown}" is not a kind of target. The kinds are ${VAULT_TARGET_KINDS.join(", ")}.`,
      "bad_args",
    );
  const s = session();
  const status = await vaultStatus(collection);
  const secrets = options.name ? status.secrets.filter((x) => x.name === options.name) : status.secrets;
  if (options.name && !secrets.length)
    throw new ArtifactError(`"${options.name}" is not in ${status.collection}.`, "not_found");
  const kinds = new Set(secrets.flatMap((x) => x.targets.map((t) => t.kind as string)));
  const nowhere = options.only?.find((kind) => !kinds.has(kind));
  if (nowhere) {
    throw new ArtifactError(
      `No target of ${status.collection}${options.name ? `/${options.name}` : ""} is ${nowhere}://…, so nothing was delivered. ${kinds.size ? `There are: ${[...kinds].join(", ")}` : "It has no targets yet"}.`,
      "not_found",
    );
  }
  const items: PushItem[] = [];
  const verify = options.verify ?? true;
  for (const secret of secrets) {
    let opened: { version: number; value: Uint8Array } | undefined;
    for (const target of secret.targets) {
      if (options.only && !options.only.includes(target.kind)) continue;
      const base = { secret: secret.name, version: secret.current_version, target: target.address, kind: target.kind };
      if (!options.force && !targetIsStale(target, secret.current_version)) {
        items.push({ ...base, action: "skipped", detail: whySkipped(target) });
        continue;
      }
      const unconfirmed = unconfirmedPlaintext(status.collection, secret.name, target.address);
      if (options.dryRun) {
        items.push({
          ...base,
          action: "planned",
          detail: `${target.delivered ? `v${target.delivered.version} → v${secret.current_version}` : "never delivered"}${unconfirmed ? `; ${unconfirmed}` : ""}`,
        });
        continue;
      }
      // What a tool said goes back to the caller and into the server's record: never with the value in it.
      const shown = (text: string | undefined) =>
        text && opened && containsValue(text, opened.value) ? WITHHELD : text;
      try {
        if (unconfirmed) throw new ArtifactError(unconfirmed, "not_confirmed");
        opened ??= await openSecret(s, status.collection, secret.name);
        const spec = parseVaultTarget(target.address);
        const result = await destinationOf(spec.kind).deliver(spec, opened.value, verify);
        const remoteRef = shown(result.remoteRef);
        const note = shown(result.note);
        await recordDelivery(s, status.collection, secret.name, target.id, {
          version: opened.version,
          result: "delivered",
          remote_ref: remoteRef,
          verified: result.verified,
          note,
        });
        items.push({
          ...base,
          version: opened.version,
          action: "delivered",
          detail: [remoteRef, result.verified ? "verified" : "", note].filter(Boolean).join(", ") || "delivered",
        });
      } catch (e) {
        const message = shown(e instanceof Error ? e.message : String(e)) ?? "";
        await recordDelivery(s, status.collection, secret.name, target.id, {
          version: opened?.version ?? secret.current_version,
          result: "failed",
          note: message.slice(0, 500),
        }).catch(() => undefined);
        items.push({ ...base, action: "failed", detail: message });
      }
    }
    opened = undefined;
  }
  const counts: Record<PushAction, number> = { skipped: 0, planned: 0, delivered: 0, failed: 0 };
  for (const item of items) counts[item.action]++;
  return { collection: status.collection, dry_run: Boolean(options.dryRun), items, counts };
}

async function recordDelivery(
  s: Session,
  collection: string,
  name: string,
  targetId: string,
  body: {
    version: number;
    result: "delivered" | "failed";
    remote_ref?: string | undefined;
    verified?: boolean | undefined;
    note?: string | undefined;
  },
): Promise<void> {
  const clean: Record<string, unknown> = { version: body.version, result: body.result };
  if (body.remote_ref) clean["remote_ref"] = body.remote_ref;
  if (body.verified) clean["verified"] = true;
  if (body.note) clean["note"] = body.note;
  await signedJson(s, "POST", `${secretPath(collection, name)}/targets/${targetId}/deliveries`, clean);
}

export function formatPush(r: PushResult): string {
  const lines = r.items.map(
    (i) =>
      `${{ skipped: "·", planned: "→", delivered: "✓", failed: "✗" }[i.action]} ${i.secret} v${i.version} → ${i.target}: ${i.detail}`,
  );
  const summary = r.dry_run
    ? `${r.counts.planned} to deliver, ${r.counts.skipped} up to date. Run without --dry-run to deliver.`
    : `${r.counts.delivered} delivered, ${r.counts.failed} failed, ${r.counts.skipped} up to date.`;
  return [...lines, summary].join("\n");
}

// ---- import: bring a value that already lives in Secret Manager into the vault ----

export interface ImportResult extends PutResult {
  target: string;
  remote_ref: string;
}

export async function vaultImport(
  collection: string,
  name: string,
  address: string,
  ledger: { description?: string; usedBy?: string } = {},
): Promise<ImportResult> {
  let spec: VaultTargetSpec;
  try {
    spec = parseVaultTarget(address);
  } catch (e) {
    throw new ArtifactError((e as Error).message, "bad_target");
  }
  if (spec.kind !== "gcp")
    throw new ArtifactError(
      "Only Secret Manager values can be imported (gcp://…): CircleCI and GitHub do not give values back.",
      "unsupported",
    );
  const { value, remoteRef } = await latestFromGcp(spec);
  const put = await vaultPut(collection, name, { bytes: value }, ledger);
  const target = await vaultTargetAdd(collection, name, formatVaultTarget(spec));
  await recordDelivery(session(), collection, name, target.id, {
    version: put.version,
    result: "delivered",
    remote_ref: remoteRef,
    verified: true,
    note: "imported from this version",
  });
  return { ...put, target: target.address, remote_ref: remoteRef };
}
