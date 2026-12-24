import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { devNull } from "node:os";
import { join, resolve } from "node:path";
import {
  formatVaultTarget,
  leavesPlaintext,
  parseVaultTarget,
  targetIsStale,
  VAULT_TARGET_KINDS,
  type VaultSecretStatus,
  type VaultStatusResponse,
  type VaultTarget,
  type VaultTargetKind,
  type VaultTargetSpec,
} from "@artifact/shared";
import { fromUtf8, utf8 } from "./bytes.ts";
import { ArtifactError, type Session, session, signedJson } from "./client.ts";
import { profileDir, writePrivateFile } from "./profile.ts";
import { vaultCollections } from "./vault/collections.ts";
import { openSecret, type PutResult, vaultPut } from "./vault/secrets.ts";
import { valueAsText } from "./vault/value.ts";
import { containsValue, shellQuote, WITHHELD } from "./vault-command.ts";

/**
 * Delivery (`artifact vault push`): each secret's targets say where its value must go; this
 * device opens the value, hands it to the destination's own tool or API, and records what it
 * delivered. Values go only to a command's standard input, an HTTPS body or a 0600 file, never
 * to an argument, a log or a return value. Design: docs/design.md, "vault push".
 */

const secretPath = (collection: string, name: string) =>
  `/api/v1/vault/collections/${encodeURIComponent(collection)}/secrets/${encodeURIComponent(name)}`;

// ---- targets ----

export async function vaultTargets(collection: string, name: string): Promise<VaultTarget[]> {
  const r = await signedJson<{ targets: VaultTarget[] }>(session(), "GET", `${secretPath(collection, name)}/targets`);
  return r.targets;
}

/** Checks the address here first, so the message is immediate, then stores its canonical form. */
export async function vaultTargetAdd(
  collection: string,
  name: string,
  address: string,
  options: { plaintextOk?: boolean } = {},
): Promise<VaultTarget> {
  let spec: VaultTargetSpec;
  try {
    spec = parseVaultTarget(address);
  } catch (e) {
    throw new ArtifactError((e as Error).message, "bad_target");
  }
  if (spec.kind === "envfile") refuseLink(spec.path);
  if (leavesPlaintext(spec) && !options.plaintextOk) {
    throw new ArtifactError(
      `${formatVaultTarget(spec)} leaves a plaintext copy on this computer. Add it with --plaintext-ok if that is intended.`,
      "plaintext_required",
    );
  }
  const target = await signedJson<VaultTarget>(session(), "POST", `${secretPath(collection, name)}/targets`, {
    address: formatVaultTarget(spec),
    ...(options.plaintextOk ? { plaintext_ok: true } : {}),
  });
  if (leavesPlaintext(spec)) notePlaintextTarget(collection, name, formatVaultTarget(spec), true);
  return target;
}

// ---- plaintext targets: written only where a person added them ----

/**
 * An envfile target writes the value in plaintext on this computer, where the agent and anything
 * running as the user can read it. So this computer writes one only after a person added it here with
 * `artifact vault target add … --plaintext-ok`, which notes it in the profile directory. Addresses on
 * the server are not signed: one that comes only from there (added on another computer, or by a
 * Worker that was taken over) writes nothing until confirmed here. The MCP tools never add one.
 */
const plaintextTargetsPath = () => join(profileDir(), "vault-plaintext-targets.json");

function plaintextTargets(): Record<string, string[]> {
  try {
    const parsed = JSON.parse(readFileSync(plaintextTargetsPath(), "utf8")) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, string[]>) : {};
  } catch {
    return {};
  }
}

function notePlaintextTarget(collection: string, name: string, address: string, keep: boolean): void {
  const all = plaintextTargets();
  const key = `${collection.trim()}/${name.trim()}`;
  const list = (Array.isArray(all[key]) ? all[key] : []).filter((a) => a !== address);
  if (keep) list.push(address);
  if (list.length) all[key] = list;
  else delete all[key];
  writePrivateFile(plaintextTargetsPath(), JSON.stringify(all, null, 2) + "\n");
}

/** True for an address that would leave a plaintext copy on this computer (envfile://). */
export function isPlaintextTarget(address: string): boolean {
  try {
    return leavesPlaintext(parseVaultTarget(address));
  } catch {
    return false;
  }
}

/** Why a plaintext target must not be written here yet, or nothing when it may be. */
function unconfirmedPlaintext(collection: string, name: string, address: string): string | undefined {
  let canonical: string;
  try {
    const spec = parseVaultTarget(address);
    if (!leavesPlaintext(spec)) return undefined;
    canonical = formatVaultTarget(spec);
  } catch {
    return undefined;
  }
  const confirmed = plaintextTargets()[`${collection}/${name}`];
  if (Array.isArray(confirmed) && confirmed.includes(canonical)) return undefined;
  return (
    "not confirmed on this computer, so nothing was written (it would leave a plaintext copy here). If you added it, on another computer or here with 0.10.0 or earlier, " +
    `confirm it here with \`artifact vault target add ${shellQuote(collection)} ${shellQuote(name)} ${shellQuote(canonical)} --plaintext-ok\`; ` +
    `if nobody did, remove it with \`artifact vault target remove ${shellQuote(collection)} ${shellQuote(name)} ${shellQuote(canonical)}\``
  );
}

export async function vaultTargetRemove(
  collection: string,
  name: string,
  addressOrId: string,
): Promise<{ removed: boolean; address: string }> {
  const targets = await vaultTargets(collection, name);
  const wanted = addressOrId.trim();
  let canonical = wanted;
  try {
    canonical = formatVaultTarget(parseVaultTarget(wanted));
  } catch {
    // an id, not an address
  }
  const target = targets.find((t) => t.id === wanted || t.address === canonical);
  if (!target)
    throw new ArtifactError(
      `"${addressOrId}" is not a target of ${collection}/${name}. \`artifact vault target list ${collection} ${name}\` shows them.`,
      "not_found",
    );
  const r = await signedJson<{ removed: boolean }>(
    session(),
    "DELETE",
    `${secretPath(collection, name)}/targets/${target.id}`,
  );
  if (isPlaintextTarget(target.address))
    notePlaintextTarget(collection, name, formatVaultTarget(parseVaultTarget(target.address)), false);
  return { removed: r.removed, address: target.address };
}

// ---- status ----

export async function vaultStatus(collection: string): Promise<VaultStatusResponse> {
  return signedJson<VaultStatusResponse>(
    session(),
    "GET",
    `/api/v1/vault/collections/${encodeURIComponent(collection)}/status`,
  );
}

/** Status of every collection this device can read. */
export async function vaultStatusAll(): Promise<VaultStatusResponse[]> {
  const { collections } = await vaultCollections();
  const out: VaultStatusResponse[] = [];
  for (const c of collections) if (c.readable) out.push(await vaultStatus(c.name));
  return out;
}

export type TargetState = "delivered" | "stale" | "never" | "failed";

/** What `status` shows for one target: delivered at the current version, behind, never delivered, or last try failed. */
export function targetState(target: VaultTarget, currentVersion: number): TargetState {
  if (target.delivered && target.delivered.version >= currentVersion) return "delivered";
  if (
    target.latest?.result === "failed" &&
    (!target.delivered || target.latest.delivered_at > target.delivered.delivered_at)
  )
    return "failed";
  return target.delivered ? "stale" : "never";
}

export function formatStatus(status: VaultStatusResponse): string {
  const lines: string[] = [];
  for (const s of status.secrets) {
    lines.push(
      `${s.name}  v${s.current_version}  ${s.updated_at.slice(0, 10)}${s.description ? `  ${s.description}` : ""}`,
    );
    if (!s.targets.length) lines.push("  (no delivery targets)");
    for (const t of s.targets) {
      const state = targetState(t, s.current_version);
      const when = t.delivered ? `${t.delivered.delivered_at.slice(0, 16).replace("T", " ")}` : "";
      const word = {
        delivered: `v${t.delivered?.version} delivered ${when}`,
        stale: `v${t.delivered?.version} STALE (push v${s.current_version})`,
        never: `NOT DELIVERED (push v${s.current_version})`,
        failed: `v${t.latest?.version} FAILED ${t.latest?.delivered_at.slice(0, 16).replace("T", " ") ?? ""}`,
      }[state];
      lines.push(`  ${t.address}  ${word}${t.plaintext_ok ? "  [plaintext]" : ""}`);
    }
  }
  return lines.join("\n") || `${status.collection} has no secrets yet.`;
}

// ---- running the destinations' tools ----

interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** Runs a command with the value on its standard input. The value never appears in an argument or in the result. */
function run(bin: string, args: string[], options: { input?: Uint8Array; cwd?: string } = {}): Promise<RunResult> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(bin, args, { cwd: options.cwd, stdio: ["pipe", "pipe", "pipe"] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on("data", (d: Buffer) => out.push(d));
    child.stderr.on("data", (d: Buffer) => err.push(d));
    child.on("error", (e) => reject(new ArtifactError(`Could not run ${bin}: ${e.message}`, "command_failed")));
    child.on("close", (code) =>
      resolvePromise({
        code: code ?? -1,
        stdout: Buffer.concat(out).toString("utf8"),
        stderr: Buffer.concat(err).toString("utf8"),
      }),
    );
    child.stdin.on("error", () => undefined);
    if (options.input) child.stdin.end(Buffer.from(options.input));
    else child.stdin.end();
  });
}

const trimmed = (text: string, max = 300) => text.trim().replace(/\s+/g, " ").slice(0, max);

/**
 * What a tool printed, shortened for a message, or WITHHELD when any of it holds the value. It is
 * checked before it is shortened: a cut can leave part of the value that no longer matches it whole.
 */
function said(text: string, value: Uint8Array | undefined, max = 300): string {
  return value && containsValue(text, value) ? WITHHELD : trimmed(text, max);
}

function failed(what: string, r: RunResult, value?: Uint8Array): never {
  const held =
    value && (containsValue(`${r.stdout}\n${r.stderr}`, value) || containsValue(`${r.stderr}\n${r.stdout}`, value));
  throw new ArtifactError(
    `${what} exited with ${r.code}: ${held ? WITHHELD : trimmed(r.stderr || r.stdout) || "(no output)"}`,
    "command_failed",
  );
}

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

export interface Delivered {
  /** What the destination called it (a version number, an updated_at). Never a value. */
  remoteRef?: string;
  /** The device read the value back and it matched, or the destination confirmed it. */
  verified: boolean;
  note?: string;
}

const gcloudBin = () => process.env["ARTIFACT_GCLOUD"] || "gcloud";

/** The version number in gcloud's "Created version [3] of the secret [name]." */
export function gcloudVersionOf(output: string): string | undefined {
  return /[Cc]reated version \[(\d+)\]/.exec(output)?.[1];
}

/**
 * What a version is asked for as: {"payload": {"data": "<base64>"}}. By itself gcloud prints the value as text, with U+FFFD
 * where it is not UTF-8. [private] keeps what it prints out of its log files, as its own format for this command does.
 */
const GCLOUD_PAYLOAD = "--format=json[private](payload.data)";

/** Reads a version, byte for byte. `value` is undefined when gcloud did not print it as asked; a read that failed late may have printed a part. */
async function accessGcp(
  spec: Extract<VaultTargetSpec, { kind: "gcp" }>,
  version: string,
): Promise<RunResult & { value: Uint8Array | undefined }> {
  const r = await run(gcloudBin(), [
    "secrets",
    "versions",
    "access",
    version,
    "--secret",
    spec.secret,
    "--project",
    spec.project,
    GCLOUD_PAYLOAD,
  ]);
  const [, data, end] = /"data":\s*"([\w+/=-]*)("?)/.exec(r.stdout) ?? [];
  return {
    ...r,
    value: data !== undefined && (end || r.code !== 0) ? new Uint8Array(Buffer.from(data, "base64url")) : undefined,
  };
}

export async function deliverGcp(
  spec: Extract<VaultTargetSpec, { kind: "gcp" }>,
  value: Uint8Array,
  verify: boolean,
): Promise<Delivered> {
  const added = await run(
    gcloudBin(),
    ["secrets", "versions", "add", spec.secret, "--project", spec.project, "--data-file=-"],
    { input: value },
  );
  if (added.code !== 0) failed(`gcloud secrets versions add ${spec.secret}`, added, value);
  const version = gcloudVersionOf(added.stdout + added.stderr);
  if (!version)
    return {
      verified: false,
      note: `added, but gcloud did not say which version: ${said(`${added.stdout}\n${added.stderr}`, value, 120)}`,
    };
  if (!verify) return { remoteRef: `version ${version}`, verified: false };
  const back = await accessGcp(spec, version);
  if (back.code !== 0)
    return {
      remoteRef: `version ${version}`,
      verified: false,
      note: `could not read version ${version} back: ${said(back.stderr, value, 120)}`,
    };
  const same = back.value !== undefined && sha256(back.value) === sha256(value);
  return {
    remoteRef: `version ${version}`,
    verified: same,
    ...(same ? {} : { note: `version ${version} read back differs from what was sent` }),
  };
}

/** Some tools end a value before its end. It is delivered then, but not as it is in the vault, and the record says so. */
const cutBy = (tool: string, what: string) => `it arrived without the ${what} at its end, which ${tool} leaves out`;

export async function deliverGithub(
  spec: Extract<VaultTargetSpec, { kind: "github" }>,
  value: Uint8Array,
): Promise<Delivered> {
  const repo = `${spec.owner}/${spec.repo}`;
  const scope = spec.environment ? ["--env", spec.environment] : [];
  const set = await run("gh", ["secret", "set", spec.name, "--repo", repo, ...scope], { input: value });
  if (set.code !== 0) failed(`gh secret set ${spec.name}`, set, value);
  const cut = value.at(-1) === 10 || value.at(-1) === 13 ? cutBy("gh", "line breaks") : undefined;
  const list = await run("gh", ["secret", "list", "--repo", repo, ...scope, "--json", "name,updatedAt"]);
  if (list.code !== 0)
    return { verified: false, note: ["set, but the list could not be read", cut].filter(Boolean).join("; ") };
  let updatedAt: string | undefined;
  try {
    updatedAt = (JSON.parse(list.stdout) as { name: string; updatedAt: string }[]).find(
      (x) => x.name === spec.name,
    )?.updatedAt;
  } catch {
    // leave undefined
  }
  return { remoteRef: updatedAt ? `updated ${updatedAt}` : undefined, verified: false, ...(cut ? { note: cut } : {}) };
}

export async function deliverWrangler(
  spec: Extract<VaultTargetSpec, { kind: "wrangler" }>,
  value: Uint8Array,
): Promise<Delivered> {
  const text = valueAsText(value, "wrangler");
  const cut = text !== text.trimEnd() ? cutBy("wrangler", "white space") : undefined;
  // wrangler loads .env and .env.local from where it runs into its own environment, and a
  // CLOUDFLARE_API_BASE_URL there would send the value and the login to another host. An explicit
  // --env-file replaces that list, so nothing is read from the working directory.
  const where = [...(spec.config ? ["--config", spec.config] : ["--name", spec.worker]), "--env-file", devNull];
  const put = await run("wrangler", ["secret", "put", spec.name, ...where], {
    input: value,
    cwd: spec.cwd ? resolve(spec.cwd) : undefined,
  });
  if (put.code !== 0) failed(`wrangler secret put ${spec.name}`, put, value);
  const list = await run("wrangler", ["secret", "list", ...where], { cwd: spec.cwd ? resolve(spec.cwd) : undefined });
  let present = false;
  try {
    present = (JSON.parse(list.stdout) as { name: string }[]).some((x) => x.name === spec.name);
  } catch {
    // older output format
  }
  return {
    remoteRef: "put",
    verified: present && !cut,
    note: ["the Worker was redeployed with the new secret", cut].filter(Boolean).join("; "),
  };
}

const circleciBase = () => (process.env["CIRCLECI_API_BASE"] || "https://circleci.com/api/v2").replace(/\/$/, "");

async function circleci<T>(token: string, method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${circleciBase()}${path}`, {
      method,
      headers: {
        "circle-token": token,
        accept: "application/json",
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    // Only the code of what went wrong: the message of a refused request can quote its headers, and the token is one.
    const code = (e as { cause?: { code?: unknown } }).cause?.code;
    throw new ArtifactError(
      `Could not reach the CircleCI API${typeof code === "string" ? ` (${code})` : ""}.`,
      "network",
    );
  }
  if (!res.ok)
    throw new ArtifactError(
      `CircleCI ${method} ${path.replace(/\/environment-variable\/.*$/, "/environment-variable/…")} answered ${res.status}.`,
      "command_failed",
    );
  return (await res.json()) as T;
}

/** CCIPAT_… or CCIPRJ_…, or 40 hex digits, as they were before that. */
const CIRCLECI_TOKEN = /^(?:CCI[A-Z]+_[\w-]+|[0-9a-f]{40})$/i;

/**
 * The token to use. A target can name any secret of the vault for it, so what does not look like a token of
 * CircleCI's is not sent there. The message says which secret it was, and nothing of what is in it.
 */
async function circleciToken(s: Session, spec: Extract<VaultTargetSpec, { kind: "circleci" }>): Promise<string> {
  const looksRight = (token: string, from: string): string => {
    if (CIRCLECI_TOKEN.test(token)) return token;
    throw new ArtifactError(
      `${from} does not hold a CircleCI API token (CCIPAT_… or 40 hex digits), so nothing was sent.`,
      "bad_token",
    );
  };
  if (spec.tokenFrom) {
    const { collection, name } = spec.tokenFrom;
    return looksRight(fromUtf8((await openSecret(s, collection, name)).value).trim(), `${collection}/${name}`);
  }
  const fromEnv = process.env["CIRCLECI_TOKEN"]?.trim();
  if (fromEnv) return looksRight(fromEnv, "CIRCLECI_TOKEN");
  throw new ArtifactError(
    "No CircleCI API token: add ?token=<collection>/<name> to the target (a vault secret that holds a personal API token), or set CIRCLECI_TOKEN.",
    "no_token",
  );
}

export async function deliverCircleci(
  s: Session,
  spec: Extract<VaultTargetSpec, { kind: "circleci" }>,
  value: Uint8Array,
): Promise<Delivered> {
  const text = valueAsText(value, "CircleCI");
  const token = await circleciToken(s, spec);
  const owner =
    "id" in spec.owner
      ? `owner-id=${encodeURIComponent(spec.owner.id)}`
      : `owner-slug=${encodeURIComponent(`${spec.owner.vcs}/${spec.owner.org}`)}`;
  const ownerName = "id" in spec.owner ? `organization ${spec.owner.id}` : `${spec.owner.vcs}/${spec.owner.org}`;
  let contextId: string | undefined;
  let page: string | undefined;
  do {
    const list = await circleci<{ items: { id: string; name: string }[]; next_page_token: string | null }>(
      token,
      "GET",
      `/context?${owner}&owner-type=organization${page ? `&page-token=${encodeURIComponent(page)}` : ""}`,
    );
    contextId = list.items.find((c) => c.name === spec.context)?.id;
    page = list.next_page_token ?? undefined;
  } while (!contextId && page);
  if (!contextId)
    throw new ArtifactError(
      `CircleCI has no context named "${spec.context}" in ${ownerName}. An organization connected through the GitHub App is named by its id: circleci://<organization id>/<context>/<VARIABLE>.`,
      "not_found",
    );
  await circleci(token, "PUT", `/context/${contextId}/environment-variable/${encodeURIComponent(spec.variable)}`, {
    value: text,
  });
  const vars = await circleci<{ items: { variable: string; updated_at: string }[] }>(
    token,
    "GET",
    `/context/${contextId}/environment-variable`,
  );
  const updated = vars.items.find((v) => v.variable === spec.variable)?.updated_at;
  return { remoteRef: updated ? `updated ${updated}` : undefined, verified: false };
}

/** The person approves a plaintext copy in this file, not wherever a link in its place points. */
function refuseLink(path: string): void {
  let to = "nothing";
  try {
    if (!lstatSync(path).isSymbolicLink()) return;
  } catch {
    return; // not there yet
  }
  try {
    to = realpathSync(path);
  } catch {
    // what it points to is not there
  }
  throw new ArtifactError(
    `${path} is a symbolic link (to ${to}); an env file target is written only as a file of its own.`,
    "bad_target",
  );
}

/** Writes `KEY=value` into a 0600 env file, replacing the existing line or appending one. */
export function writeEnvLine(path: string, key: string, value: string): { created: boolean } {
  const quoted = /[\s#"'\\]/.test(value) || value === "" ? JSON.stringify(value) : value;
  const line = `${key}=${quoted}`;
  const exists = existsSync(path);
  const text = exists ? readFileSync(path, "utf8") : "";
  const lines = text.split(/\r?\n/);
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  const index = lines.findIndex((l) => new RegExp(`^(export\\s+)?${key}\\s*=`).test(l));
  if (index >= 0) lines[index] = line;
  else lines.push(line);
  writePrivateFile(path, lines.join("\n") + "\n");
  return { created: !exists };
}

export function deliverEnvfile(spec: Extract<VaultTargetSpec, { kind: "envfile" }>, value: Uint8Array): Delivered {
  const text = valueAsText(value, "an env file");
  if (text.includes("\n"))
    throw new ArtifactError(
      "An env file line cannot hold a value with line breaks; use --out <file> instead.",
      "bad_value",
    );
  refuseLink(spec.path);
  const { created } = writeEnvLine(spec.path, spec.key, text);
  const back = readFileSync(spec.path, "utf8")
    .split(/\r?\n/)
    .some((l) => l === `${spec.key}=${text}` || l === `${spec.key}=${JSON.stringify(text)}`);
  // No remote ref: a file names nothing, and a hash of the value would let whoever sees the record
  // (the agent, the Worker) test guesses of a weak value.
  return { verified: back, note: created ? "file created" : undefined };
}

async function deliver(s: Session, spec: VaultTargetSpec, value: Uint8Array, verify: boolean): Promise<Delivered> {
  switch (spec.kind) {
    case "gcp":
      return deliverGcp(spec, value, verify);
    case "github":
      return deliverGithub(spec, value);
    case "circleci":
      return deliverCircleci(s, spec, value);
    case "wrangler":
      return deliverWrangler(spec, value);
    case "envfile":
      return deliverEnvfile(spec, value);
  }
}

// ---- push ----

export interface PushOptions {
  /** One secret; every secret of the collection by default. */
  name?: string;
  /** Show what would be delivered, open nothing. */
  dryRun?: boolean;
  /** Deliver even where the record says the current version arrived. */
  force?: boolean;
  /** Only these kinds, each of which some target must have: a name that matches nothing is a mistake, not a push with nothing to do. */
  only?: string[];
  /** Read back where possible (Secret Manager). Default true. */
  verify?: boolean;
}

export type PushAction = "skipped" | "planned" | "delivered" | "failed";

export interface PushItem {
  secret: string;
  version: number;
  target: string;
  kind: VaultTargetKind;
  action: PushAction;
  /** Why it was skipped, or what the destination said. Never a value. */
  detail: string;
}

export interface PushResult {
  collection: string;
  dry_run: boolean;
  items: PushItem[];
  counts: Record<PushAction, number>;
}

function whySkipped(target: VaultTarget, current: number): string {
  return `v${target.delivered?.version} already delivered ${target.delivered?.delivered_at.slice(0, 16).replace("T", " ")}`;
}

export async function vaultPush(collection: string, options: PushOptions = {}): Promise<PushResult> {
  const unknown = options.only?.find((kind) => !(VAULT_TARGET_KINDS as readonly string[]).includes(kind));
  if (unknown !== undefined)
    throw new ArtifactError(
      `"${unknown}" is not a kind of target. The kinds are ${VAULT_TARGET_KINDS.join(", ")}.`,
      "bad_args",
    );
  const s = session();
  const status = await vaultStatus(collection);
  const secrets = options.name ? status.secrets.filter((x) => x.name === options.name) : status.secrets;
  if (options.name && !secrets.length)
    throw new ArtifactError(`"${options.name}" is not in ${status.collection}.`, "not_found");
  const kinds = new Set(secrets.flatMap((x) => x.targets.map((t) => t.kind as string)));
  const nowhere = options.only?.find((kind) => !kinds.has(kind));
  if (nowhere) {
    throw new ArtifactError(
      `No target of ${status.collection}${options.name ? `/${options.name}` : ""} is ${nowhere}://…, so nothing was delivered. ${kinds.size ? `There are: ${[...kinds].join(", ")}` : "It has no targets yet"}.`,
      "not_found",
    );
  }
  const items: PushItem[] = [];
  const verify = options.verify ?? true;
  for (const secret of secrets) {
    let opened: { version: number; value: Uint8Array } | undefined;
    for (const target of secret.targets) {
      if (options.only && !options.only.includes(target.kind)) continue;
      const base = { secret: secret.name, version: secret.current_version, target: target.address, kind: target.kind };
      if (!options.force && !targetIsStale(target, secret.current_version)) {
        items.push({ ...base, action: "skipped", detail: whySkipped(target, secret.current_version) });
        continue;
      }
      const unconfirmed = unconfirmedPlaintext(status.collection, secret.name, target.address);
      if (options.dryRun) {
        items.push({
          ...base,
          action: "planned",
          detail: `${target.delivered ? `v${target.delivered.version} → v${secret.current_version}` : "never delivered"}${unconfirmed ? `; ${unconfirmed}` : ""}`,
        });
        continue;
      }
      // What a tool said goes back to the caller and into the server's record: never with the value in it.
      const shown = (text: string | undefined) =>
        text && opened && containsValue(text, opened.value) ? WITHHELD : text;
      try {
        if (unconfirmed) throw new ArtifactError(unconfirmed, "not_confirmed");
        opened ??= await openSecret(s, status.collection, secret.name);
        const spec = parseVaultTarget(target.address);
        const result = await deliver(s, spec, opened.value, verify);
        const remoteRef = shown(result.remoteRef);
        const note = shown(result.note);
        await recordDelivery(s, status.collection, secret.name, target.id, {
          version: opened.version,
          result: "delivered",
          remote_ref: remoteRef,
          verified: result.verified,
          note,
        });
        items.push({
          ...base,
          version: opened.version,
          action: "delivered",
          detail: [remoteRef, result.verified ? "verified" : "", note].filter(Boolean).join(", ") || "delivered",
        });
      } catch (e) {
        const message = shown(e instanceof Error ? e.message : String(e)) ?? "";
        await recordDelivery(s, status.collection, secret.name, target.id, {
          version: opened?.version ?? secret.current_version,
          result: "failed",
          note: message.slice(0, 500),
        }).catch(() => undefined);
        items.push({ ...base, action: "failed", detail: message });
      }
    }
    opened = undefined;
  }
  const counts: Record<PushAction, number> = { skipped: 0, planned: 0, delivered: 0, failed: 0 };
  for (const item of items) counts[item.action]++;
  return { collection: status.collection, dry_run: Boolean(options.dryRun), items, counts };
}

async function recordDelivery(
  s: Session,
  collection: string,
  name: string,
  targetId: string,
  body: {
    version: number;
    result: "delivered" | "failed";
    remote_ref?: string | undefined;
    verified?: boolean | undefined;
    note?: string | undefined;
  },
): Promise<void> {
  const clean: Record<string, unknown> = { version: body.version, result: body.result };
  if (body.remote_ref) clean["remote_ref"] = body.remote_ref;
  if (body.verified) clean["verified"] = true;
  if (body.note) clean["note"] = body.note;
  await signedJson(s, "POST", `${secretPath(collection, name)}/targets/${targetId}/deliveries`, clean);
}

export function formatPush(r: PushResult): string {
  const lines = r.items.map(
    (i) =>
      `${{ skipped: "·", planned: "→", delivered: "✓", failed: "✗" }[i.action]} ${i.secret} v${i.version} → ${i.target}: ${i.detail}`,
  );
  const summary = r.dry_run
    ? `${r.counts.planned} to deliver, ${r.counts.skipped} up to date. Run without --dry-run to deliver.`
    : `${r.counts.delivered} delivered, ${r.counts.failed} failed, ${r.counts.skipped} up to date.`;
  return [...lines, summary].join("\n");
}

// ---- import: bring a value that already lives in Secret Manager into the vault ----

export interface ImportResult extends PutResult {
  target: string;
  remote_ref: string;
}

export async function vaultImport(
  collection: string,
  name: string,
  address: string,
  ledger: { description?: string; usedBy?: string } = {},
): Promise<ImportResult> {
  let spec: VaultTargetSpec;
  try {
    spec = parseVaultTarget(address);
  } catch (e) {
    throw new ArtifactError((e as Error).message, "bad_target");
  }
  if (spec.kind !== "gcp")
    throw new ArtifactError(
      "Only Secret Manager values can be imported (gcp://…): CircleCI and GitHub do not give values back.",
      "unsupported",
    );
  const described = await run(gcloudBin(), [
    "secrets",
    "versions",
    "describe",
    "latest",
    "--secret",
    spec.secret,
    "--project",
    spec.project,
    "--format=value(name)",
  ]);
  if (described.code !== 0) failed(`gcloud secrets versions describe ${spec.secret}`, described);
  const remoteVersion = described.stdout.trim().split("/").pop() ?? "latest";
  const accessed = await accessGcp(spec, remoteVersion);
  // What it printed is never shown: the value may be in it.
  if (accessed.code !== 0)
    failed(
      `gcloud secrets versions access ${spec.secret}`,
      { ...accessed, stdout: "" },
      accessed.value ?? utf8(accessed.stdout),
    );
  if (!accessed.value)
    throw new ArtifactError(
      `gcloud did not give the value of ${spec.secret} in the form asked for (--format=json), so nothing was imported.`,
      "command_failed",
    );
  const put = await vaultPut(collection, name, { bytes: accessed.value }, ledger);
  const target = await vaultTargetAdd(collection, name, formatVaultTarget(spec));
  await recordDelivery(session(), collection, name, target.id, {
    version: put.version,
    result: "delivered",
    remote_ref: `version ${remoteVersion}`,
    verified: true,
    note: "imported from this version",
  });
  return { ...put, target: target.address, remote_ref: `version ${remoteVersion}` };
}

export type { VaultSecretStatus };
