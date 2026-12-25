import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { session } from "../client.ts";
import { ArtifactError } from "../error.ts";
import { writePrivateFile } from "../profile.ts";
import { checkName } from "./names.ts";
import { type CheckedCommand, checkCommand } from "./pipes/check.ts";
import { shownOutputs } from "./printed.ts";
import { openSecret } from "./secrets.ts";
import { runTool } from "./tool.ts";

/** Where a value goes. Only a person at a terminal gets `reveal`. */
export type ValueSink = { file: string } | { command: string[] } | { reveal: true };

export interface UseResult {
  collection: string;
  name: string;
  version: number;
  bytes: number;
  /** Where it went: the file path, the command, or the value itself for `reveal`. */
  delivered: { file: string } | PipeResult | { value: Uint8Array };
}

export interface PipeResult {
  command: string;
  exit_code: number;
  /** What the command printed, cut short, where it does not hold the value. */
  stdout: string;
  stderr: string;
}

/** Opens a version, the latest unless given, and brings its value where it is wanted, without showing it on the way. */
export async function vaultUse(
  collectionName: string,
  secretName: string,
  sink: ValueSink,
  version?: number,
): Promise<UseResult> {
  // Checked before anything is opened.
  const command = "command" in sink ? checkCommand(sink.command) : undefined;
  const s = session();
  const collection = checkName("collection", collectionName);
  const name = checkName("secret", secretName);
  const opened = await openSecret(s, collection, name, version);
  const used = { collection, name, version: opened.version, bytes: opened.value.length };
  if (command) return { ...used, delivered: await pipeInto(command, opened.value) };
  if ("file" in sink) {
    const file = resolve(sink.file);
    writePrivateFile(file, opened.value);
    return { ...used, delivered: { file } };
  }
  return { ...used, delivered: { value: opened.value } };
}

/**
 * Gives a value to a checked command, which runs in an empty private folder: files where the agent works cannot steer it
 * (wrangler reads `.env` from its working directory, and a CLOUDFLARE_API_BASE_URL there would send the value and the
 * login elsewhere; gh would pick the repository from the git remote). It is the tool itself, not $ARTIFACT_GCLOUD, which
 * vault push takes: a wrapper is a program of its own, often kept where an agent edits files, and here the agent chooses
 * when it runs.
 */
async function pipeInto({ pipe, args, display }: CheckedCommand, value: Uint8Array): Promise<PipeResult> {
  pipe.checkValue?.(value);
  const cwd = mkdtempSync(join(tmpdir(), "artifact-vault-"));
  try {
    const ran = await runTool(pipe.tool, args, { input: value, cwd });
    const result = { exit_code: ran.code, ...shownOutputs(ran, value) };
    if (ran.code !== 0)
      throw new ArtifactError(
        `${display} exited with ${ran.code}: ${(result.stderr || result.stdout).slice(0, 500) || "(no output)"}`,
        "command_failed",
        result,
      );
    return { command: display, ...result };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
