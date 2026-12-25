import { z } from "zod";
import { VAULT_NAME } from "./vault.ts";

/**
 * Delivery (`artifact vault push`): each secret lists where its value must go, as
 * `<kind>://<address>` strings; the device that can open the value delivers it and records what
 * it delivered. The Worker stores targets and delivery records; it never holds a value or a
 * credential for a destination. Design: docs/design.md, "vault push".
 *
 *   gcp://<project>/<secret id>                       Secret Manager, a new version via gcloud
 *   circleci://<vcs>/<org>/<context>/<VARIABLE>[?token=<collection>/<name>]
 *   circleci://<organization id>/<context>/<VARIABLE>[?token=…]
 *                                                     a context variable via the v2 API (an org connected through
 *                                                     the GitHub App has no vcs/org slug, only an id)
 *   github://<owner>/<repo>/<NAME>[?environment=<env>] an Actions secret via gh
 *   wrangler://<worker>/<NAME>[?config=<path>&cwd=<dir>] a Worker secret via wrangler
 *   envfile://<absolute path>#<KEY>                   a KEY= line in a 0600 file on this computer
 */
export const VAULT_TARGET_KINDS = ["gcp", "circleci", "github", "wrangler", "envfile"] as const;
export type VaultTargetKind = (typeof VAULT_TARGET_KINDS)[number];

type AnySpec =
  | { kind: "gcp"; project: string; secret: string }
  | {
      kind: "circleci";
      owner: { vcs: "gh" | "bb"; org: string } | { id: string };
      context: string;
      variable: string;
      tokenFrom?: { collection: string; name: string };
    }
  | { kind: "github"; owner: string; repo: string; name: string; environment?: string }
  | { kind: "wrangler"; worker: string; name: string; config?: string; cwd?: string }
  | { kind: "envfile"; path: string; key: string };

/** An address taken apart, of any kind or of a certain one. */
export type VaultTargetSpec<K extends VaultTargetKind = VaultTargetKind> = Extract<AnySpec, { kind: K }>;

export const MAX_VAULT_TARGET_ADDRESS = 400;

/** What wrangler takes for the name of a Worker. */
export const WORKER_NAME = /^[a-z0-9_][a-z0-9_-]{0,62}$/;
const PROJECT = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
const SECRET_ID = /^[A-Za-z0-9_-]{1,255}$/;
const SLUG = /^[A-Za-z0-9_.-]{1,100}$/;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,199}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An address as it was written, and what follows its `<kind>://`. */
interface Given {
  address: string;
  path: string;
  query: string;
  fragment: string;
}

function fail({ address }: Given, why: string): never {
  throw new Error(`"${address}" is not a delivery target: ${why}`);
}

/** What is between the slashes of the path. `form` says how such an address is written. */
function partsOf(given: Given, count: number, form: string): string[] {
  const parts = given.path.split("/");
  if (parts.length !== count || parts.includes("")) fail(given, `write ${form}`);
  return parts;
}

function optionsOf(given: Given, allowed: string[]): Record<string, string> {
  const options: Record<string, string> = {};
  for (const part of given.query.split("&").filter(Boolean)) {
    const eq = part.indexOf("=");
    const key = decodeURIComponent(eq < 0 ? part : part.slice(0, eq));
    if (!allowed.includes(key)) fail(given, `unknown option "${key}" (allowed: ${allowed.join(", ") || "none"})`);
    options[key] = decodeURIComponent(eq < 0 ? "" : part.slice(eq + 1));
  }
  return options;
}

/** How the addresses of a kind are read, and written in the one form that is stored and shown. */
interface Form<K extends VaultTargetKind> {
  parse(given: Given): VaultTargetSpec<K>;
  format(spec: VaultTargetSpec<K>): string;
}

const FORMS: { [K in VaultTargetKind]: Form<K> } = {
  gcp: {
    parse(given) {
      const [project = "", secret = ""] = partsOf(given, 2, "gcp://<project>/<secret id>");
      if (!PROJECT.test(project)) fail(given, `"${project}" is not a GCP project id`);
      if (!SECRET_ID.test(secret)) fail(given, `"${secret}" is not a Secret Manager secret id`);
      optionsOf(given, []);
      return { kind: "gcp", project, secret };
    },
    format: ({ project, secret }) => `gcp://${project}/${secret}`,
  },

  circleci: {
    parse(given) {
      const parts = given.path.split("/");
      const byId = parts.length === 3 && UUID.test(parts[0]!);
      const owner = byId ? { id: parts[0]! } : circleciOrganization(given);
      const [context = "", variable = ""] = parts.slice(-2);
      if (!SLUG.test(context)) fail(given, "the context name uses letters, digits, - _ .");
      if (!ENV_NAME.test(variable)) fail(given, `"${variable}" is not a variable name`);
      const { token } = optionsOf(given, ["token"]);
      const tokenFrom = token === undefined ? {} : { tokenFrom: circleciToken(given, token) };
      return { kind: "circleci", owner, context, variable, ...tokenFrom };
    },
    format({ owner, context, variable, tokenFrom }) {
      const organization = "id" in owner ? owner.id : `${owner.vcs}/${owner.org}`;
      const token = tokenFrom ? `?token=${tokenFrom.collection}/${tokenFrom.name}` : "";
      return `circleci://${organization}/${context}/${variable}${token}`;
    },
  },

  github: {
    parse(given) {
      const [owner = "", repo = "", name = ""] = partsOf(
        given,
        3,
        "github://<owner>/<repo>/<NAME>[?environment=<env>]",
      );
      if (!SLUG.test(owner) || !SLUG.test(repo)) fail(given, "owner and repo use letters, digits, - _ .");
      if (!ENV_NAME.test(name) || /^GITHUB_/i.test(name)) fail(given, `"${name}" is not an Actions secret name`);
      const { environment } = optionsOf(given, ["environment"]);
      if (environment === undefined) return { kind: "github", owner, repo, name };
      if (!/^[A-Za-z0-9_. -]{1,100}$/.test(environment))
        fail(given, "the environment name is 1 to 100 letters, digits, - _ . or spaces");
      return { kind: "github", owner, repo, name, environment };
    },
    format({ owner, repo, name, environment }) {
      const option = environment ? `?environment=${encodeURIComponent(environment)}` : "";
      return `github://${owner}/${repo}/${name}${option}`;
    },
  },

  wrangler: {
    parse(given) {
      const [worker = "", name = ""] = partsOf(given, 2, "wrangler://<worker>/<NAME>[?config=<path>&cwd=<dir>]");
      if (!WORKER_NAME.test(worker)) fail(given, `"${worker}" is not a Worker name`);
      if (!ENV_NAME.test(name)) fail(given, `"${name}" is not a secret name`);
      const { config, cwd } = optionsOf(given, ["config", "cwd"]);
      return { kind: "wrangler", worker, name, ...(config && { config }), ...(cwd && { cwd }) };
    },
    format({ worker, name, config, cwd }) {
      const options = Object.entries({ config, cwd }).flatMap(([key, value]) =>
        value ? [`${key}=${encodeURIComponent(value)}`] : [],
      );
      return `wrangler://${worker}/${name}${options.length ? `?${options.join("&")}` : ""}`;
    },
  },

  envfile: {
    parse(given) {
      const { path, fragment } = given;
      if (!path.startsWith("/")) fail(given, "write envfile:///absolute/path/.env#KEY");
      if (!ENV_NAME.test(fragment))
        fail(given, "put the variable name after #, e.g. envfile:///home/me/app/.env.local#API_KEY");
      optionsOf(given, []);
      return { kind: "envfile", path, key: fragment };
    },
    format: ({ path, key }) => `envfile://${path}#${key}`,
  },
};

function circleciOrganization(given: Given): { vcs: "gh" | "bb"; org: string } {
  const forms = "circleci://<gh|bb>/<org>/<context>/<VARIABLE>, or circleci://<organization id>/<context>/<VARIABLE>";
  const [vcs, org = ""] = partsOf(given, 4, forms);
  if (vcs !== "gh" && vcs !== "bb")
    fail(
      given,
      `the VCS is gh or bb, not "${vcs}" (an organization connected through the GitHub App is named by its id instead)`,
    );
  if (!SLUG.test(org)) fail(given, "the org uses letters, digits, - _ .");
  return { vcs, org };
}

function circleciToken(given: Given, token: string): { collection: string; name: string } {
  const [collection = "", name = "", ...more] = token.split("/");
  if (more.length || !VAULT_NAME.test(collection) || !VAULT_NAME.test(name))
    fail(given, "token=<collection>/<name> names a vault secret that holds the CircleCI API token");
  return { collection, name };
}

const formOf = <K extends VaultTargetKind>(kind: K): Form<K> => FORMS[kind];

/** Parses a target address; the message of the thrown Error says what is wrong. */
export function parseVaultTarget(address: string): VaultTargetSpec {
  const trimmed = address.trim();
  const [, written, path = "", query = "", fragment = ""] =
    /^([a-z0-9]+):\/\/([^?#]*)(?:\?([^#]*))?(?:#(.*))?$/.exec(trimmed) ?? [];
  const given = { address, path, query, fragment };
  if (trimmed.length > MAX_VAULT_TARGET_ADDRESS) fail(given, `longer than ${MAX_VAULT_TARGET_ADDRESS} characters`);
  const kinds = VAULT_TARGET_KINDS.join(", ");
  if (!written) fail(given, `write it as <kind>://<address>, with one of ${kinds}`);
  const kind = VAULT_TARGET_KINDS.find((known) => known === written);
  if (!kind) fail(given, `unknown kind "${written}" (use ${kinds})`);
  return formOf(kind).parse(given);
}

/** The canonical string of a parsed target, as stored and shown. */
export function formatVaultTarget(spec: VaultTargetSpec): string {
  return formOf(spec.kind).format(spec);
}

/** True for the one kind that leaves a plaintext copy behind (a file on the device). */
export function leavesPlaintext(spec: VaultTargetSpec): boolean {
  return spec.kind === "envfile";
}

// ---- API ----

/** POST /api/v1/vault/collections/:name/secrets/:secret/targets */
export const vaultTargetCreateSchema = z.object({
  address: z.string().trim().min(1).max(MAX_VAULT_TARGET_ADDRESS),
  /** Required for envfile targets: the person accepted that a plaintext copy stays on the device. */
  plaintext_ok: z.boolean().optional(),
});
export type VaultTargetCreate = z.infer<typeof vaultTargetCreateSchema>;

/** POST /api/v1/vault/collections/:name/secrets/:secret/targets/:id/deliveries */
export const vaultDeliveryCreateSchema = z.object({
  version: z.number().int().min(1),
  result: z.enum(["delivered", "failed"]),
  /** What the destination called it: a Secret Manager version number, an updated_at, … Never a value. */
  remote_ref: z.string().trim().max(200).optional(),
  /** The device read the value back (or the destination confirmed it) and it matched. */
  verified: z.boolean().optional(),
  note: z.string().trim().max(500).optional(),
});
export type VaultDeliveryCreate = z.infer<typeof vaultDeliveryCreateSchema>;

export interface VaultDelivery {
  id: string;
  version: number;
  result: "delivered" | "failed";
  remote_ref: string | null;
  verified_at: string | null;
  delivered_at: string;
  delivered_by: string;
  note: string | null;
}

export interface VaultTarget {
  id: string;
  kind: VaultTargetKind;
  address: string;
  plaintext_ok: boolean;
  added_by: string;
  added_at: string;
  removed_at: string | null;
  /** The newest delivery record, delivered or failed. */
  latest: VaultDelivery | null;
  /** The newest successful delivery. */
  delivered: VaultDelivery | null;
}

/** One secret with its targets, for `vault status` and `vault push`. */
export interface VaultSecretStatus {
  name: string;
  description: string | null;
  used_by: string | null;
  current_version: number;
  updated_at: string;
  targets: VaultTarget[];
}

export interface VaultStatusResponse {
  collection: string;
  key_version: number;
  secrets: VaultSecretStatus[];
}

/** Whether a target needs a delivery: nothing delivered yet, or an older version than the current one. */
export function targetIsStale(target: VaultTarget, currentVersion: number): boolean {
  return !target.delivered || target.delivered.version < currentVersion;
}
