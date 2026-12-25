import type { VaultTargetKind } from "@artifact/shared";
import { circleci } from "./circleci.ts";
import type { Destination } from "./destination.ts";
import { envfile } from "./envfile.ts";
import { gcp } from "./gcp.ts";
import { github } from "./github.ts";
import { wrangler } from "./wrangler.ts";

/** Every kind of target. Another one is a file like these, its line here, and its form of address in @artifact/shared. */
const DESTINATIONS: { [K in VaultTargetKind]: Destination<K> } = { gcp, circleci, github, wrangler, envfile };

export function destinationOf<K extends VaultTargetKind>(kind: K): Destination<K> {
  return DESTINATIONS[kind];
}
