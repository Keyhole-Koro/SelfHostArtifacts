import { targetIsStale, type VaultStatusResponse, type VaultTarget } from "@artifact/shared";
import { session, signedJson } from "../client.ts";
import { vaultCollections } from "./collections.ts";
import { collectionPath } from "./names.ts";

/** The secrets of a collection with their targets, and what each target has. */

export async function vaultStatus(collection: string): Promise<VaultStatusResponse> {
  return signedJson(session(), "GET", `${collectionPath(collection)}/status`);
}

/** Status of every collection that this computer can read. */
export async function vaultStatusAll(): Promise<VaultStatusResponse[]> {
  const { collections } = await vaultCollections();
  const all: VaultStatusResponse[] = [];
  for (const { name, readable } of collections) if (readable) all.push(await vaultStatus(name));
  return all;
}

export function formatStatus({ collection, secrets }: VaultStatusResponse): string {
  const lines = secrets.flatMap(({ name, current_version, updated_at, description, targets }) => [
    `${name}  v${current_version}  ${updated_at.slice(0, 10)}${description ? `  ${description}` : ""}`,
    ...targets.map((t) => `  ${t.address}  ${standing(t, current_version)}${t.plaintext_ok ? "  [plaintext]" : ""}`),
    ...(targets.length ? [] : ["  (no delivery targets)"]),
  ]);
  return lines.join("\n") || `${collection} has no secrets yet.`;
}

/** What is at a target: the current version, an older one or nothing. The last two give way to a try that failed since. */
function standing(target: VaultTarget, current: number): string {
  const { delivered, latest } = target;
  if (delivered && !targetIsStale(target, current))
    return `v${delivered.version} delivered ${toTheMinute(delivered.delivered_at)}`;
  if (latest?.result === "failed" && (!delivered || latest.delivered_at > delivered.delivered_at))
    return `v${latest.version} FAILED ${toTheMinute(latest.delivered_at)}`;
  return delivered ? `v${delivered.version} STALE (push v${current})` : `NOT DELIVERED (push v${current})`;
}

export const toTheMinute = (at: string) => at.slice(0, 16).replace("T", " ");
