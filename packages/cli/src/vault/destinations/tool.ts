import { spawn } from "node:child_process";
import { once } from "node:events";
import { text } from "node:stream/consumers";
import { ArtifactError } from "../../error.ts";
import { containsValue, WITHHELD } from "../../vault-command.ts";

/** The command-line tool of a destination, which has the login there. */

export interface Ran {
  code: number;
  stdout: string;
  stderr: string;
}

/** Runs a tool, with `input` on its standard input. */
export async function runTool(
  bin: string,
  args: string[],
  { input, cwd }: { input?: Uint8Array; cwd?: string } = {},
): Promise<Ran> {
  const child = spawn(bin, args, { cwd, stdio: "pipe" });
  child.stdin.on("error", () => undefined); // it may end without having read all
  child.stdin.end(input);
  try {
    const [stdout, stderr, [code]] = await Promise.all([text(child.stdout), text(child.stderr), once(child, "close")]);
    return { code: code ?? -1, stdout, stderr };
  } catch (e) {
    throw new ArtifactError(`Could not run ${bin}: ${(e as Error).message}`, "command_failed");
  }
}

const shortened = (printed: string, max: number) => printed.trim().replace(/\s+/g, " ").slice(0, max);

/**
 * What a tool printed, shortened for a message, or WITHHELD when any of it holds the value. It is
 * checked before it is shortened: a cut can leave part of the value that no longer matches it whole.
 */
export function said(printed: string, value: Uint8Array): string {
  return containsValue(printed, value) ? WITHHELD : shortened(printed, 120);
}

/** `value`: what the tool had or may have printed, if there is one. Half of it can be in each of the two outputs. */
export function toolFailed(what: string, { code, stdout, stderr }: Ran, value?: Uint8Array): ArtifactError {
  const held = value && (containsValue(`${stdout}\n${stderr}`, value) || containsValue(`${stderr}\n${stdout}`, value));
  const printed = held ? WITHHELD : shortened(stderr || stdout, 300) || "(no output)";
  return new ArtifactError(`${what} exited with ${code}: ${printed}`, "command_failed");
}

/** The entry of this name in the list that a tool prints as JSON; nothing when it prints something else, as older ones do. */
export function listed<T extends { name: string }>({ stdout }: Ran, name: string): T | undefined {
  try {
    return (JSON.parse(stdout) as T[]).find((entry) => entry.name === name);
  } catch {
    return undefined;
  }
}

/** Some tools end a value before its end. It is delivered then, but not as it is in the vault, and the record says so. */
export const cutBy = (tool: string, what: string) =>
  `it arrived without the ${what} at its end, which ${tool} leaves out`;
