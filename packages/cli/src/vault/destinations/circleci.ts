import type { VaultTargetSpec } from "@artifact/shared";
import { fromUtf8 } from "../../bytes.ts";
import { session } from "../../client.ts";
import { ArtifactError } from "../../error.ts";
import { openSecret } from "../secrets.ts";
import { valueAsText } from "../value.ts";
import type { Destination } from "./destination.ts";

/** A variable of a CircleCI context, through the v2 API. CircleCI gives it to nobody again, and only says when it was set. */

const base = () => (process.env["CIRCLECI_API_BASE"] || "https://circleci.com/api/v2").replace(/\/$/, "");

async function ask<T>(token: string, method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${base()}${path}`, {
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
const TOKEN = /^(?:CCI[A-Z]+_[\w-]+|[0-9a-f]{40})$/i;

/**
 * The token to use. A target can name any secret of the vault for it, so what does not look like a token of
 * CircleCI's is not sent there. The message says which secret it was, and nothing of what is in it.
 */
async function tokenFor({ tokenFrom }: VaultTargetSpec<"circleci">): Promise<string> {
  const token = tokenFrom
    ? fromUtf8((await openSecret(session(), tokenFrom.collection, tokenFrom.name)).value).trim()
    : process.env["CIRCLECI_TOKEN"]?.trim();
  if (!token && !tokenFrom)
    throw new ArtifactError(
      "No CircleCI API token: add ?token=<collection>/<name> to the target (a vault secret that holds a personal API token), or set CIRCLECI_TOKEN.",
      "no_token",
    );
  if (token && TOKEN.test(token)) return token;
  const from = tokenFrom ? `${tokenFrom.collection}/${tokenFrom.name}` : "CIRCLECI_TOKEN";
  throw new ArtifactError(
    `${from} does not hold a CircleCI API token (CCIPAT_… or 40 hex digits), so nothing was sent.`,
    "bad_token",
  );
}

/** The id of a context, which has to be looked for by its name. */
async function contextId(token: string, { owner, context }: VaultTargetSpec<"circleci">): Promise<string> {
  const [query, ownerName] =
    "id" in owner
      ? [`owner-id=${encodeURIComponent(owner.id)}`, `organization ${owner.id}`]
      : [`owner-slug=${encodeURIComponent(`${owner.vcs}/${owner.org}`)}`, `${owner.vcs}/${owner.org}`];
  let page: string | null = "";
  do {
    const next = page && `&page-token=${encodeURIComponent(page)}`;
    const list: { items: { id: string; name: string }[]; next_page_token: string | null } = await ask(
      token,
      "GET",
      `/context?${query}&owner-type=organization${next}`,
    );
    const found = list.items.find((c) => c.name === context);
    if (found) return found.id;
    page = list.next_page_token;
  } while (page);
  throw new ArtifactError(
    `CircleCI has no context named "${context}" in ${ownerName}. An organization connected through the GitHub App is named by its id: circleci://<organization id>/<context>/<VARIABLE>.`,
    "not_found",
  );
}

export const circleci = {
  async deliver(spec, value) {
    const text = valueAsText(value, "CircleCI");
    const token = await tokenFor(spec);
    const variables = `/context/${await contextId(token, spec)}/environment-variable`;
    await ask(token, "PUT", `${variables}/${encodeURIComponent(spec.variable)}`, { value: text });
    const { items } = await ask<{ items: { variable: string; updated_at: string }[] }>(token, "GET", variables);
    const updated = items.find((v) => v.variable === spec.variable)?.updated_at;
    return { remoteRef: updated && `updated ${updated}`, verified: false };
  },
} satisfies Destination<"circleci">;
