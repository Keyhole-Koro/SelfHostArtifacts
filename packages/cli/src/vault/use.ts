import { resolve } from "node:path";
import { session } from "../client.ts";
import { ArtifactError } from "../error.ts";
import { writePrivateFile } from "../profile.ts";
import { type CommandPlan, checkCommand, type PipeResult, pipeValue } from "../vault-command.ts";
import { checkName } from "./names.ts";
import { openSecret } from "./secrets.ts";
import { valueAsText } from "./value.ts";

/** Where a value goes. Only a person at a terminal gets `reveal`. */
export type ValueSink = { file: string } | { command: string[] } | { reveal: true };

export interface UseResult {
  collection: string;
  name: string;
  version: number;
  bytes: number;
  /** Where it went: the file path, the command, or the value itself for `reveal`. */
  delivered: { file: string } | ({ command: string } & PipeResult) | { value: Uint8Array };
}

/** Opens a version, the latest unless given, and brings its value where it is wanted, without showing it on the way. */
export async function vaultUse(
  collectionName: string,
  secretName: string,
  sink: ValueSink,
  version?: number,
): Promise<UseResult> {
  // Checked before anything is opened; what runs is rebuilt from the checked parts.
  const plan = "command" in sink ? checkCommand(sink.command) : undefined;
  const s = session();
  const collection = checkName("collection", collectionName);
  const name = checkName("secret", secretName);
  const opened = await openSecret(s, collection, name, version);
  const used = { collection, name, version: opened.version, bytes: opened.value.length };
  if (plan) return { ...used, delivered: await pipeInto(plan, opened.value) };
  if ("file" in sink) {
    const file = resolve(sink.file);
    writePrivateFile(file, opened.value);
    return { ...used, delivered: { file } };
  }
  return { ...used, delivered: { value: opened.value } };
}

/** What the command printed comes back only where it does not hold the value. */
async function pipeInto(plan: CommandPlan, value: Uint8Array): Promise<{ command: string } & PipeResult> {
  if (plan.tool === "wrangler" || plan.tool === "circleci") valueAsText(value, plan.tool);
  const result = await pipeValue(plan, value);
  if (result.exit_code !== 0)
    throw new ArtifactError(
      `${plan.display} exited with ${result.exit_code}: ${(result.stderr || result.stdout).slice(0, 500) || "(no output)"}`,
      "command_failed",
      { ...result },
    );
  return { command: plan.display, ...result };
}
