import { VAULT_NAME } from "@artifact/shared";
import { ArtifactError } from "../error.ts";

/** The names of collections and secrets, and where the site has what is called so. */

export function checkName(kind: "collection" | "secret", name: string): string {
  const trimmed = name.trim();
  if (!VAULT_NAME.test(trimmed))
    throw new ArtifactError(
      `"${name}" is not a valid ${kind} name: use letters, digits, - _ . (at most 100 characters).`,
      "bad_name",
    );
  return trimmed;
}

export const collectionPath = (collection: string) => `/api/v1/vault/collections/${encodeURIComponent(collection)}`;

export const secretPath = (collection: string, name: string) =>
  `${collectionPath(collection)}/secrets/${encodeURIComponent(name)}`;
