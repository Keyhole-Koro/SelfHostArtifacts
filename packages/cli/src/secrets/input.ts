import { ArtifactError } from "../error.ts";
import type { Zod } from "../operation.ts";
import type { KeySelection } from "../secret.ts";

/** What several of the tools take, and how the command writes the same. */

export const label = (z: Zod) =>
  z.string().describe('What is being handed over, shown to the recipient (not secret), e.g. "Mail passwords"');

export const hours = (z: Zod) =>
  z.number().int().min(1).max(168).optional().describe("How long the link works; 72 by default, at most 168");

export const file = (z: Zod) => z.string().describe("Absolute path of the file that holds the values");

export const keys = (z: Zod) =>
  z
    .union([z.array(z.string()), z.record(z.string(), z.string())])
    .optional()
    .describe('Items to send: ["KEY", …] keeps the names; {"KEY": "Shown name"} renames them. All items by default');

/** --key NAME keeps the name; --key NAME=Shown name renames it. */
export function keysFrom(given: string[] | undefined): KeySelection | undefined {
  if (!given?.some((key) => key.includes("="))) return given;
  return Object.fromEntries(
    given.map((key) => {
      const eq = key.indexOf("=");
      return eq < 0 ? [key, key] : [key.slice(0, eq), key.slice(eq + 1)];
    }),
  );
}

export function secretId(id: string): string {
  const trimmed = id.trim();
  if (!/^[0-9a-z]{16}$/.test(trimmed))
    throw new ArtifactError(
      `"${id}" is not a secret request id. Use the id that secret_request returned ("artifact secret status" lists them), not the recipient's link.`,
      "bad_id",
    );
  return trimmed;
}
