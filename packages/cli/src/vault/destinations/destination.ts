import type { VaultTargetKind, VaultTargetSpec } from "@artifact/shared";
import type { Ran } from "../../program.ts";

export interface Delivered {
  /** What the destination called it (a version number, an updated_at). Never a value. */
  remoteRef?: string;
  /** The value was read back and is the same, or the destination confirmed it. */
  verified: boolean;
  note?: string;
}

/**
 * A place that values are delivered to, by its own tool or API. The value goes to a command's standard input, into the
 * body of an HTTPS request or into a 0600 file, and never into an argument, a log or what is returned here.
 */
export interface Destination<K extends VaultTargetKind> {
  /** Refuses an address that does not lead where it says, as far as this computer can see. Asked before it is stored. */
  check?(spec: VaultTargetSpec<K>): void;
  /** Hands a value over, and looks for what can be known of its arrival. `verify`: read it back, where that is a step of its own. */
  deliver(spec: VaultTargetSpec<K>, value: Uint8Array, verify: boolean): Promise<Delivered>;
}

/** Some tools end a value before its end. It is delivered then, but not as it is in the vault, and the record says so. */
export const cutBy = (tool: string, what: string) =>
  `it arrived without the ${what} at its end, which ${tool} leaves out`;

/** The entry of this name in the list that a tool prints as JSON; nothing when it prints something else, as older ones do. */
export function listed<T extends { name: string }>({ stdout }: Ran, name: string): T | undefined {
  try {
    return (JSON.parse(stdout) as T[]).find((entry) => entry.name === name);
  } catch {
    return undefined;
  }
}
