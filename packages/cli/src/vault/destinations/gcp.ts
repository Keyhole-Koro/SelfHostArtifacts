import type { VaultTargetSpec } from "@artifact/shared";
import { sha256Hex, utf8 } from "../../bytes.ts";
import { ArtifactError } from "../../error.ts";
import { type Ran, runProgram } from "../../program.ts";
import { setting } from "../../setting.ts";
import { said, toolFailed } from "../printed.ts";
import type { Destination } from "./destination.ts";

/** Google's Secret Manager, through gcloud: each delivery is a new version, which can be read back. */

/** ARTIFACT_GCLOUD names a wrapper to run in its place. */
const gcloud = (args: string[], input?: Uint8Array) =>
  runProgram(setting("GCLOUD") || "gcloud", ["secrets", "versions", ...args], { input });

/** The version number in gcloud's "Created version [3] of the secret [name]." */
export function gcloudVersionOf(output: string): string | undefined {
  return /[Cc]reated version \[(\d+)\]/.exec(output)?.[1];
}

/**
 * What a version is asked for as: {"payload": {"data": "<base64>"}}. By itself gcloud prints the value as text, with U+FFFD
 * where it is not UTF-8. [private] keeps what it prints out of its log files, as its own format for this command does.
 */
const PAYLOAD = "--format=json[private](payload.data)";

/**
 * Reads a version, byte for byte. `value` is undefined when gcloud did not print it as asked;
 * a read that failed late may have printed a part.
 */
async function access(
  { project, secret }: VaultTargetSpec<"gcp">,
  version: string,
): Promise<Ran & { value: Uint8Array | undefined }> {
  const ran = await gcloud(["access", version, "--secret", secret, "--project", project, PAYLOAD]);
  const [, data, end] = /"data":\s*"([\w+/=-]*)("?)/.exec(ran.stdout) ?? [];
  const whole = data !== undefined && (end || ran.code !== 0);
  return { ...ran, value: whole ? new Uint8Array(Buffer.from(data, "base64url")) : undefined };
}

export const gcp = {
  async deliver(spec, value, verify) {
    const added = await gcloud(["add", spec.secret, "--project", spec.project, "--data-file=-"], value);
    if (added.code !== 0) throw toolFailed(`gcloud secrets versions add ${spec.secret}`, added, value);
    const version = gcloudVersionOf(added.stdout + added.stderr);
    if (!version) {
      const words = said(`${added.stdout}\n${added.stderr}`, value);
      return { verified: false, note: `added, but gcloud did not say which version: ${words}` };
    }
    const remoteRef = `version ${version}`;
    if (!verify) return { remoteRef, verified: false };
    const back = await access(spec, version);
    if (back.code !== 0) {
      const words = said(back.stderr, value);
      return { remoteRef, verified: false, note: `could not read version ${version} back: ${words}` };
    }
    if (!back.value || sha256Hex(back.value) !== sha256Hex(value))
      return { remoteRef, verified: false, note: `version ${version} read back differs from what was sent` };
    return { remoteRef, verified: true };
  },
} satisfies Destination<"gcp">;

/** The latest version that is there, for `vault import`. */
export async function latestFromGcp(spec: VaultTargetSpec<"gcp">): Promise<{ value: Uint8Array; remoteRef: string }> {
  const { project, secret } = spec;
  const described = await gcloud([
    "describe",
    "latest",
    "--secret",
    secret,
    "--project",
    project,
    "--format=value(name)",
  ]);
  if (described.code !== 0) throw toolFailed(`gcloud secrets versions describe ${secret}`, described);
  const version = described.stdout.trim().split("/").at(-1)!;
  const ran = await access(spec, version);
  // What it printed is never shown: the value may be in it.
  if (ran.code !== 0)
    throw toolFailed(`gcloud secrets versions access ${secret}`, { ...ran, stdout: "" }, ran.value ?? utf8(ran.stdout));
  if (!ran.value)
    throw new ArtifactError(
      `gcloud did not give the value of ${secret} in the form asked for (--format=json), so nothing was imported.`,
      "command_failed",
    );
  return { value: ran.value, remoteRef: `version ${version}` };
}
