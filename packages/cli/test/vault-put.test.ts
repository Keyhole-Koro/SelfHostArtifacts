import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "@artifact/testing";
import { generateKeyPair } from "../src/crypto.ts";
import { vaultPut } from "../src/vault/secrets.ts";
import { type CliFixture, cliFixture } from "./cli-fixture.ts";

/** A collection that this computer may put values into, but not read: the site tells it nothing but where a put stands. */
const SECRET = "/api/v1/vault/collections/harbor-prod/secrets/DROPPED";
let f: CliFixture;
let current: number;

beforeEach(async () => {
  const { publicKey } = await generateKeyPair();
  current = 0;
  f = await cliFixture((method, url, body) => {
    if (method === "GET" && url === "/api/v1/vault/collections/harbor-prod")
      return { json: { name: "harbor-prod", key_version: 1, public_key: publicKey, my_grant: null } };
    if (method === "GET")
      return { status: 403, json: { error: { code: "no_grant", message: "This device cannot open the collection." } } };
    const { version } = JSON.parse(body) as { version: number };
    if (method !== "PUT" || url !== SECRET) return { status: 404, json: {} };
    if (version !== current + 1)
      return {
        status: 409,
        json: { error: { code: "version_conflict", message: `is at version ${current}` }, current_version: current },
      };
    current = version;
    return { status: 201, json: { version } };
  });
  process.env["XDG_CONFIG_HOME"] = join(f.work, "config");
  delete process.env["ARTIFACT_PROFILE"];
});
afterEach(() => f.close());

describe("artifact vault put, from a computer that may not read the collection", () => {
  it("creates a secret, and adds versions to one that is there", async () => {
    for (const version of [1, 2, 3])
      expect(await vaultPut("harbor-prod", "DROPPED", { value: `v${version}` })).toMatchObject({ version });
    expect(f.requests.filter((r) => r.startsWith("PUT"))).toHaveLength(5);
  });

  it("gives up when somebody else is always faster", async () => {
    current = 5;
    const { stop, answers } = overtaking();
    await expect(vaultPut("harbor-prod", "DROPPED", { value: "x" })).rejects.toThrow(/is at version/);
    stop();
    expect(answers()).toBe(3);
  });
});

/** Another computer puts a version whenever this one has been told which there is. */
function overtaking(): { stop(): void; answers(): number } {
  const seen = f.requests.length;
  const push = f.requests.push.bind(f.requests);
  f.requests.push = (...r) => {
    if (r[0]?.startsWith("PUT")) current++;
    return push(...r);
  };
  return {
    stop: () => (f.requests.push = push),
    answers: () => f.requests.slice(seen).filter((r) => r.startsWith("PUT")).length,
  };
}
