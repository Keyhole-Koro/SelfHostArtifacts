/** What stands in the place of GitHub where it says which run is asking (src/core/github-token.ts). */
import { afterAll, beforeAll } from "@codesk/testing";
import { base64url, utf8 } from "../../src/core/encoding.ts";
import { forgetKeys } from "../../src/core/github-token.ts";
import { ORIGIN } from "./helpers.ts";
import { idOf } from "./runs.ts";

const ISSUER = "https://token.actions.githubusercontent.com";
const RS256 = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
const makeKey = () =>
  crypto.subtle.generateKey({ ...RS256, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, [
    "sign",
    "verify",
  ]) as Promise<CryptoKeyPair>;

/** How often its keys were asked for, and what it answers instead of them. */
export const github: { asked: number; says?: (() => Response) | undefined } = { asked: 0 };
let ours: CryptoKeyPair;
/** Somebody else's key, under the name of GitHub's. */
let others: CryptoKeyPair;

/** For a file of tests: from its beginning on, until its end. */
export function standInForGitHubsKeys(): void {
  const real = globalThis.fetch;
  beforeAll(async () => {
    [ours, others] = await Promise.all([makeKey(), makeKey()]);
    const jwk = await crypto.subtle.exportKey("jwk", ours.publicKey);
    forgetKeys();
    globalThis.fetch = async (address, init) => {
      if (String(address) !== `${ISSUER}/.well-known/jwks`) return real(address, init);
      github.asked++;
      return github.says?.() ?? Response.json({ keys: [{ ...jwk, kid: "k1", use: "sig" }] });
    };
  });
  afterAll(() => {
    globalThis.fetch = real;
  });
}

/** What GitHub says of a run of `workflow`, as its documentation has it, names aside. */
export const claims = (repository: string, workflow = "explain.yml", now = Date.now()) => ({
  iss: ISSUER,
  aud: ORIGIN,
  sub: `repo:${repository}:ref:refs/heads/main`,
  iat: Math.floor(now / 1000),
  nbf: Math.floor(now / 1000) - 300,
  exp: Math.floor(now / 1000) + 300,
  repository,
  repository_id: String(idOf(repository)),
  repository_owner: repository.split("/")[0],
  ref: "refs/heads/main",
  ref_type: "branch",
  event_name: "workflow_dispatch",
  run_id: "53273516478",
  run_attempt: "1",
  workflow: "Explain",
  workflow_ref: `${repository}/.github/workflows/${workflow}@refs/heads/main`,
  job_workflow_ref: `${repository}/.github/workflows/${workflow}@refs/heads/main`,
});

export async function signed(
  said: object,
  { head = {}, by = "ours" }: { head?: object; by?: "ours" | "others" } = {},
): Promise<string> {
  const text = [{ alg: "RS256", kid: "k1", typ: "JWT", ...head }, said]
    .map((part) => base64url(utf8(JSON.stringify(part))))
    .join(".");
  const { privateKey } = by === "ours" ? ours : others;
  return `${text}.${base64url(new Uint8Array(await crypto.subtle.sign(RS256, privateKey, utf8(text))))}`;
}
