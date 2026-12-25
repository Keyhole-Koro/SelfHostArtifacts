import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, renameSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "@artifact/testing";
import { generateKeyPair } from "../src/crypto.ts";
import { vaultCreate } from "../src/vault/collections.ts";
import { vaultKey } from "../src/vault/device-key.ts";
import { keyringLibrary } from "../src/vault/keystore.ts";
import { vaultUse } from "../src/vault/use.ts";
import { type CliFixture, cliFixture } from "./cli-fixture.ts";

/**
 * A keyring library that behaves as @napi-rs/keyring does on Linux: a keyring service that may be gone
 * (no message bus, over SSH) or locked, and the kernel's keyring, which it takes silently instead of a
 * service that is gone, unless it is told which one is meant. A restart empties the kernel's.
 */
const keyring = {
  service: new Map<string, string>(),
  kernel: new Map<string, string>(),
  state: "open" as "open" | "locked" | "gone",
};
// Before any test: never the keyring of whoever runs this.
keyringLibrary.load = async () => ({
  Entry: class {
    private readonly keys: Map<string, string>;
    private readonly name: string;
    constructor(service: string, user: string, options?: { linux?: { store?: string } }) {
      const store = options?.linux?.store;
      if (keyring.state === "gone" && store === "secret-service")
        throw new Error("Platform failure: DBus error: Failed to connect to socket\n");
      this.keys = store === "keyutils" || keyring.state === "gone" ? keyring.kernel : keyring.service;
      this.name = `${service}/${user}`;
    }
    private open() {
      if (keyring.state === "locked" && this.keys === keyring.service)
        throw new Error("Couldn't access platform storage: Secret Service: unlock prompt was dismissed");
      return this.keys;
    }
    getPassword = () => this.open().get(this.name) ?? null;
    setPassword = (value: string) => void this.open().set(this.name, value);
    deletePassword = () => this.open().delete(this.name);
  },
});

const PROFILE = "made-up-profile";
const PLACE = `artifact/${PROFILE}/vault-key`;

let f: CliFixture;
let dir: string;
let site: { id: string; public_key: string } | undefined;
const file = () => join(dir, "vault-key.json");
const changes = () => f.requests.filter((r) => !r.startsWith("GET "));

/** A computer whose key is in the keyring and registered with the site; `config`: whether its settings still say so. */
async function computerWithKey(config = true) {
  const pair = await generateKeyPair();
  keyring.service.set(PLACE, JSON.stringify(pair.privateJwk));
  site = { id: "member1", public_key: pair.publicKey };
  const settings = JSON.parse(readFileSync(join(dir, "config.json"), "utf8")) as object;
  if (config)
    writeFileSync(
      join(dir, "config.json"),
      JSON.stringify({ ...settings, vault_member_id: "member1", vault_public_key: pair.publicKey }),
    );
  return pair;
}

beforeEach(async () => {
  keyring.service.clear();
  keyring.kernel.clear();
  keyring.state = "open";
  site = undefined;
  f = await cliFixture((method, url, body) => {
    const view = () => ({ ...site, kind: "device", device_id: "dev1", device_name: "laptop", revoked_at: null });
    if (url === "/api/v1/vault/members")
      return {
        json: {
          members: [
            { id: "owner", kind: "owner", device_id: null, public_key: "x", revoked_at: null },
            ...(site ? [view()] : []),
          ],
        },
      };
    if (method === "PUT" && url === "/api/v1/vault/members/me") {
      site = { id: site?.id ?? "member1", public_key: (JSON.parse(body) as { public_key: string }).public_key };
      return { json: view() };
    }
    return { status: 404, json: { error: { code: "not_found", message: `no ${url}` } } };
  });
  dir = join(dirname(f.profile), PROFILE);
  renameSync(f.profile, dir);
  process.env["XDG_CONFIG_HOME"] = join(f.work, "config");
  process.env["ARTIFACT_PROFILE"] = PROFILE;
  delete process.env["ARTIFACT_KEYRING"];
});
afterEach(async () => {
  process.env["ARTIFACT_KEYRING"] = "file";
  delete process.env["ARTIFACT_PROFILE"];
  await f.close();
});

describe("a vault key that is registered but cannot be read", () => {
  it("is not replaced, and the message says how to read it and what a new one costs", async () => {
    for (const [state, config, why] of [
      ["locked", true, "unlock prompt was dismissed"],
      ["gone", true, "Failed to connect to socket"],
      ["gone", false, "Failed to connect"],
    ] as const) {
      const pair = await computerWithKey(config);
      keyring.state = state;
      for (const attempt of [
        () => vaultKey(),
        () => vaultCreate("demo"),
        () => vaultUse("demo", "API_KEY", { command: ["gh", "secret", "set", "X", "--repo", "o/r"] }),
      ]) {
        const said = await attempt().then(
          () => "it went through",
          (e: Error) => e.message,
        );
        expect(said).toContain("it cannot be read now. Nothing was changed.");
        expect(said).toContain(why);
        expect(said).toMatch(/log in at the computer's own screen, or unlock the keyring/);
        expect(said).toMatch(
          /`artifact vault key --replace` makes a new one: this computer can then open no collection until .*`artifact vault grant`.*`artifact vault recover`/,
        );
      }
      expect(changes()).toEqual([]);
      expect(existsSync(file())).toBe(false);
      expect(keyring.kernel.size).toBe(0);

      keyring.state = "open";
      expect(await vaultKey()).toMatchObject({ member_id: "member1", store: "keyring" });
      expect(site!.public_key).toBe(pair.publicKey);
      f.requests.length = 0;
    }
  });

  it("is said to be gone when it is, and which place was not looked at when that was asked for", async () => {
    await computerWithKey();
    process.env["ARTIFACT_KEYRING"] = "file";
    await expect(vaultKey()).rejects.toThrow(`ARTIFACT_KEYRING=file is set, so only ${file()} was looked at.`);
    delete process.env["ARTIFACT_KEYRING"];
    keyring.service.set(PLACE, JSON.stringify((await generateKeyPair()).privateJwk)); // another key, not the registered one
    writeFileSync(file(), "{ damaged");
    await expect(vaultKey()).rejects.toThrow(`It is neither in this computer's keyring nor in ${file()}.`);
    expect(changes()).toEqual([]);
  });

  it("is replaced with --replace, and the new one is used even when the keyring still has the old one", async () => {
    const old = await computerWithKey();
    keyring.state = "locked";
    const made = await vaultKey({ replace: true });
    expect(made).toMatchObject({ member_id: "member1", store: "file" });
    expect(site!.public_key).not.toBe(old.publicKey);
    keyring.state = "open";
    f.requests.length = 0;
    expect(await vaultKey()).toEqual(made);
    expect(f.requests).toEqual([]);
  });
});

describe("the first key of a computer", () => {
  const lock = () => join(dir, "vault-key.lock");

  for (const state of ["open", "gone"] as const)
    it(`is one, also when several commands need it at once (keyring ${state})`, async () => {
      keyring.state = state;
      const [made, ...others] = await Promise.all([vaultKey(), vaultKey(), vaultKey()]);
      expect(others).toEqual([made, made]);
      expect(await vaultKey()).toEqual(made);
      expect(f.requests).toEqual(["GET /api/v1/vault/members", "PUT /api/v1/vault/members/me"]);
      expect(existsSync(lock())).toBe(false);
    });

  it("does not wait for a command that was stopped while it made one", async () => {
    const { pid } = spawnSync(process.execPath, ["--version"]);
    writeFileSync(lock(), String(pid));
    await vaultKey();
    expect(existsSync(lock())).toBe(false);
  });

  it("does not wait longer than a minute for a command that does not end", async () => {
    writeFileSync(lock(), String(process.pid));
    const before = new Date(Date.now() - 61_000);
    utimesSync(lock(), before, before);
    await vaultKey();
    expect(existsSync(lock())).toBe(false);
  });
});

describe("a computer without a keyring service", () => {
  it("keeps a new key in the file, where a restart does not lose it", async () => {
    keyring.state = "gone";
    const made = await vaultKey();
    expect(made.store).toBe("file");
    keyring.kernel.clear(); // a restart
    expect(await vaultKey()).toEqual(made);
    expect(changes()).toEqual(["PUT /api/v1/vault/members/me"]);
  });

  it("puts a key into the file that an earlier version left in the kernel's memory", {
    skip: process.platform !== "linux",
  }, async () => {
    await computerWithKey();
    keyring.kernel.set(PLACE, keyring.service.get(PLACE)!);
    keyring.service.clear();
    keyring.state = "gone";
    const key = await vaultKey();
    expect(key.store).toBe("file");
    keyring.kernel.clear();
    expect(await vaultKey()).toEqual(key);
    expect(changes()).toEqual([]);
  });
});
