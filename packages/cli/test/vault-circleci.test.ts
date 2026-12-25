import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "@artifact/testing";
import { vaultPush } from "../src/vault/push.ts";
import { COLLECTION, type Fixture, vaultFixture } from "./vault-fixture.ts";

/** Delivery to a CircleCI context, against a made-up API on this computer. */
const ORG = "0a1b2c3d-1111-4222-8333-444455556666";
const UPDATED = "2026-12-01T00:00:00Z";
const HEX = "0123456789abcdef0123456789abcdef01234567";

let f: Fixture;
let api: Server;
let asked: { token: string | undefined; request: string; body: string }[];
/** The names of the contexts there, by page. */
let contexts: string[][];
let refusesValues: boolean;

beforeEach(async () => {
  f = await vaultFixture();
  await f.put("KEY", "the value");
  asked = [];
  contexts = [["ctx"]];
  refusesValues = false;
  api = createServer((req, res) => {
    let body = "";
    req.on("data", (d: Buffer) => (body += d.toString()));
    req.on("end", () => {
      const { pathname: path, searchParams } = new URL(req.url ?? "", "http://api");
      asked.push({ token: req.headers["circle-token"] as string | undefined, request: `${req.method} ${path}`, body });
      const variables = { items: [{ variable: "KEY", updated_at: UPDATED }] };
      const page = Number(searchParams.get("page-token"));
      const items = contexts[page]!.map((name) => ({ id: name === "ctx" ? "c1" : "c2", name }));
      const answer =
        path === "/context"
          ? { items, next_page_token: contexts[page + 1] ? String(page + 1) : null }
          : req.method === "PUT"
            ? variables.items[0]
            : variables;
      if (req.method === "PUT" && refusesValues) res.statusCode = 403;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(answer));
    });
  });
  await new Promise<void>((done) => api.listen(0, "127.0.0.1", done));
  process.env["CIRCLECI_API_BASE"] = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
});
afterEach(async () => {
  delete process.env["CIRCLECI_API_BASE"];
  delete process.env["CIRCLECI_TOKEN"];
  await new Promise((done) => api.close(done));
  await f.close();
});

/** Pushes KEY with this token, and everything that came back or went into the server's record, as one text. */
async function push(token: { secret?: string; env?: string }) {
  if (token.secret !== undefined) await f.put("TOKEN", token.secret);
  if (token.env !== undefined) process.env["CIRCLECI_TOKEN"] = token.env;
  f.serverTarget("KEY", `circleci://${ORG}/ctx/KEY${token.secret === undefined ? "" : `?token=${COLLECTION}/TOKEN`}`);
  const { items } = await vaultPush(COLLECTION, { name: "KEY" });
  return { item: items[0]!, told: JSON.stringify([items, f.deliveries]) };
}

describe("CircleCI", () => {
  const good: [string, { secret?: string; env?: string }][] = [
    ["a personal token in the vault", { secret: `CCIPAT_FakeFakeFakeFakeFakeFa_${HEX}\n` }],
    ["a project token in the vault", { secret: `CCIPRJ_FakeFakeFakeFakeFakeFa_${HEX}` }],
    ["a token of the old form in the environment", { env: HEX }],
  ];
  for (const [what, token] of good)
    it(`gets the value with ${what}`, async () => {
      const { item } = await push(token);
      expect(item).toMatchObject({ action: "delivered", detail: `updated ${UPDATED}` });
      expect(asked.map((a) => a.request)).toEqual([
        "GET /context",
        "PUT /context/c1/environment-variable/KEY",
        "GET /context/c1/environment-variable",
      ]);
      expect(new Set(asked.map((a) => a.token))).toEqual(new Set([Object.values(token)[0]!.trim()]));
      expect(JSON.parse(asked[1]!.body)).toEqual({ value: "the value" });
    });

  const bad: [string, string][] = [
    ["a private key", "-----BEGIN PRIVATE KEY-----\nTUlJRXZR\nSUJBREFO\n-----END PRIVATE KEY-----\n"],
    ["a password", "made-up-db-password"],
    ["a token with something after it", `${HEX}\nmade-up-second-line`],
  ];
  for (const [what, secret] of bad)
    it(`is not sent ${what} that a target names as the token, and nobody is told what it is`, async () => {
      const { item, told } = await push({ secret });
      expect(item).toMatchObject({
        action: "failed",
        detail: `${COLLECTION}/TOKEN does not hold a CircleCI API token (CCIPAT_… or 40 hex digits), so nothing was sent.`,
      });
      expect(asked).toEqual([]);
      for (const line of secret.trim().split("\n")) expect(told).not.toContain(line);
    });

  it("does not repeat a token from the environment that is none", async () => {
    const { item, told } = await push({ env: "two\nlines" });
    expect(item.detail).toMatch(/^CIRCLECI_TOKEN does not hold a CircleCI API token/);
    expect(told).not.toMatch(/two|lines/);
  });

  it("is asked for all pages of contexts", async () => {
    contexts = [["another"], [], ["ctx"]];
    expect((await push({ env: HEX })).item.action).toBe("delivered");
    expect(asked.slice(0, 4).map((a) => a.request)).toEqual([
      "GET /context",
      "GET /context",
      "GET /context",
      "PUT /context/c1/environment-variable/KEY",
    ]);
  });

  it("gets nothing without a token, the context, or the right to change it, and the message says which", async () => {
    expect((await push({})).item.detail).toMatch(/^No CircleCI API token: add \?token=<collection>\/<name>/);
    process.env["CIRCLECI_TOKEN"] = HEX;
    const again = async () => (await vaultPush(COLLECTION, { name: "KEY" })).items[0]!.detail;
    contexts = [["another"]];
    expect(await again()).toMatch(new RegExp(`^CircleCI has no context named "ctx" in organization ${ORG}\\.`));
    contexts = [["ctx"]];
    refusesValues = true;
    expect(await again()).toBe("CircleCI PUT /context/c1/environment-variable/… answered 403.");
  });

  it("says why it cannot be reached, and not with which token", async () => {
    process.env["CIRCLECI_API_BASE"] = "http://127.0.0.1:9";
    const { item, told } = await push({ env: HEX });
    expect(item).toMatchObject({
      action: "failed",
      detail: expect.stringMatching(/^Could not reach the CircleCI API( \(\w+\))?\.$/),
    });
    expect(told).not.toContain(HEX);
  });
});
