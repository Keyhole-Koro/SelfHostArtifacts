/**
 * Which run of a workflow is asking: GitHub gives a run a token that says so (OpenID Connect), signed with GitHub's own
 * key. So a workflow needs no secret of this site, and a run can only say what it is.
 * https://docs.github.com/en/actions/concepts/security/openid-connect
 */
import { z } from "zod";
import { Refusal } from "./refusal.ts";
import { bytesOf } from "./signed.ts";

const ISSUER = "https://token.actions.githubusercontent.com";
const KEYS = `${ISSUER}/.well-known/jwks`;
const RS256 = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
const PATIENCE_MS = 8000;
/** GitHub's keys are asked for again after this time, and at most so often when a token names one that is not known. */
const KEPT_MS = 60 * 60_000;
const ASKED_AGAIN_MS = 60_000;
/** So far the clocks may be apart. */
const LEEWAY_S = 60;
const LONGEST = 10_000;

const headSchema = z.object({ alg: z.literal("RS256"), kid: z.string().max(200) });

/** GitHub writes its numbers as texts. */
const number = z.union([z.string().regex(/^\d+$/), z.number().int().transform(String)]);

const identitySchema = z.object({
  iss: z.literal(ISSUER),
  aud: z.string(),
  exp: z.number(),
  nbf: z.number(),
  /** "my-org/app", and by which GitHub knows it: a name can go to somebody else. */
  repository: z.string(),
  repository_id: number,
  /** "refs/heads/main" */
  ref: z.string(),
  /** "my-org/app/.github/workflows/explain.yml@refs/heads/main" */
  workflow_ref: z.string(),
  event_name: z.string(),
  run_id: number,
});
/** What GitHub says of a run. */
export type RunIdentity = z.infer<typeof identitySchema>;

type Key = JsonWebKey & { kid?: string };
let kept: { at: number; keys: Key[] } | undefined;

/** For tests: as in a Worker that has just begun. */
export const forgetKeys = (): void => {
  kept = undefined;
};

async function keyCalled(kid: string, now: number): Promise<Key | undefined> {
  const known = kept?.keys.find((key) => key.kid === kid);
  const age = kept ? now - kept.at : Number.POSITIVE_INFINITY;
  if (known && age < KEPT_MS) return known;
  if (age < ASKED_AGAIN_MS) return undefined;
  try {
    const answer = await fetch(KEYS, { signal: AbortSignal.timeout(PATIENCE_MS) });
    if (!answer.ok) throw new Error(`GitHub answered ${answer.status}`);
    const { keys } = (await answer.json()) as { keys: Key[] };
    kept = { at: now, keys };
  } catch (error) {
    console.error("github-token.keys", error instanceof Error ? error.message : String(error));
    throw new Refusal(503, "no_keys", "GitHub's keys cannot be read just now. Try again in a minute.");
  }
  return kept.keys.find((key) => key.kid === kid);
}

function partOf<T>(schema: z.ZodType<T>, text: string | undefined): T | undefined {
  const bytes = bytesOf(text ?? "");
  try {
    return bytes && schema.safeParse(JSON.parse(new TextDecoder().decode(bytes))).data;
  } catch {
    return undefined;
  }
}

/** Reads the token of a run that was made for `audience`, and is refused when GitHub has not signed it, or for another. */
export async function runIdentity(token: string, audience: string, now = Date.now()): Promise<RunIdentity> {
  const wrong = (why: string) => new Refusal(401, "bad_token", why);
  const [head, body, signature, ...more] = token.length > LONGEST ? [] : token.split(".");
  const named = partOf(headSchema, head);
  const signed = bytesOf(signature ?? "");
  if (!named || !body || !signed || more.length)
    throw wrong(
      "Send the token that GitHub gives to a run: a job with the permission `id-token: write` can ask for it.",
    );
  const jwk = await keyCalled(named.kid, now);
  const key = jwk && (await crypto.subtle.importKey("jwk", jwk, RS256, false, ["verify"]));
  const said = new TextEncoder().encode(`${head}.${body}`);
  if (!key || !(await crypto.subtle.verify(RS256, key, signed, said))) throw wrong("GitHub has not signed this token.");
  const identity = partOf(identitySchema, body);
  if (!identity) throw wrong("The token does not say which run it is of.");
  if (identity.aud !== audience)
    throw wrong(`The token is for ${identity.aud.slice(0, 200)}. Ask for one for ${audience}.`);
  const seconds = now / 1000;
  if (identity.exp + LEEWAY_S < seconds || identity.nbf - LEEWAY_S > seconds)
    throw wrong("The token is of another time. Ask for one right before it is used.");
  return identity;
}
