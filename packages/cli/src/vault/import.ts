import { session } from "../client.ts";
import { ArtifactError } from "../error.ts";
import { latestFromGcp } from "./destinations/gcp.ts";
import { type PutResult, vaultPut } from "./secrets.ts";
import { parseTarget, recordDelivery, vaultTargetAdd } from "./targets.ts";

export interface ImportResult extends PutResult {
  target: string;
  remote_ref: string;
}

/** Brings a value that already lives in Secret Manager into the vault, with that place as a target that has it. */
export async function vaultImport(
  collection: string,
  name: string,
  address: string,
  ledger: { description?: string; usedBy?: string } = {},
): Promise<ImportResult> {
  const spec = parseTarget(address);
  if (spec.kind !== "gcp")
    throw new ArtifactError(
      "Only Secret Manager values can be imported (gcp://…): CircleCI and GitHub do not give values back.",
      "unsupported",
    );
  const { value, remoteRef: remote_ref } = await latestFromGcp(spec);
  const put = await vaultPut(collection, name, { bytes: value }, ledger);
  const target = await vaultTargetAdd(collection, name, address);
  await recordDelivery(session(), collection, name, target.id, {
    version: put.version,
    result: "delivered",
    remote_ref,
    verified: true,
    note: "imported from this version",
  });
  return { ...put, target: target.address, remote_ref };
}
