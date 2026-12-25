import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type VaultCollectionDetail,
  type VaultStatusResponse,
  type VaultTarget,
  type VaultVersionResponse,
  vaultContext,
} from "@artifact/shared";
import { utf8 } from "../src/bytes.ts";
import { generateKeyPair, randomKey, seal, wrapTo } from "../src/crypto.ts";
import { type CliFixture, cliFixture, type Reply, useProfile } from "./cli-fixture.ts";

/**
 * A stand-in for the site that holds one vault collection, encrypted the way the site keeps it, so tests
 * open real values with this device's key. This process uses its profile. Fake commands go in `bin`, which
 * the caller puts first on PATH. Every value here is made up.
 */

export const COLLECTION = "test-prod";
const MEMBER = "member-device";

export interface Fixture extends CliFixture {
  bin: string;
  /** Bodies of the delivery records the device sent. */
  deliveries: Record<string, unknown>[];
  put(name: string, value: string | Uint8Array, version?: number): Promise<void>;
  /** A target that exists only on the site, as if another computer (or whoever took the site over) added it. */
  serverTarget(name: string, address: string): void;
  /** A shell script named `name` in `bin`. */
  fake(name: string, script: string): void;
}

/** Gives the computer a key to the vault that the site knows as this member, as `artifact vault key` does. */
export function giveVaultKey(
  { profile }: CliFixture,
  memberId: string,
  { publicKey, privateJwk }: Awaited<ReturnType<typeof generateKeyPair>>,
): void {
  const config = join(profile, "config.json");
  const settings = JSON.parse(readFileSync(config, "utf8")) as object;
  writeFileSync(config, JSON.stringify({ ...settings, vault_member_id: memberId, vault_public_key: publicKey }));
  writeFileSync(join(profile, "vault-key.json"), JSON.stringify(privateJwk), { mode: 0o600 });
}

const json = (status: number, body: unknown): Reply => ({ status, json: body });
const notFound = (message: string) => json(404, { error: { code: "not_found", message } });

export async function vaultFixture(): Promise<Fixture> {
  const device = await generateKeyPair();
  const collectionKey = await generateKeyPair();
  const grant = await wrapTo(
    device.publicKey,
    vaultContext.collectionKey(COLLECTION, 1, MEMBER),
    utf8(JSON.stringify(collectionKey.privateJwk)),
  );

  const versions = new Map<string, VaultVersionResponse>();
  const targets = new Map<string, VaultTarget[]>();
  const deliveries: Record<string, unknown>[] = [];
  let nextId = 1;

  const newTarget = (address: string, plaintextOk: boolean): VaultTarget => ({
    id: `t${nextId++}`,
    kind: address.slice(0, address.indexOf(":")) as VaultTarget["kind"],
    address,
    plaintext_ok: plaintextOk,
    added_by: "dev1",
    added_at: "2026-11-20T00:00:00Z",
    removed_at: null,
    latest: null,
    delivered: null,
  });

  const route = (method: string, path: string, body: Record<string, unknown>): Reply => {
    const base = `/api/v1/vault/collections/${COLLECTION}`;
    if (method === "GET" && path === `${base}/status`) {
      const secrets = [...versions.keys()].map((name) => ({
        name,
        description: null,
        used_by: null,
        current_version: versions.get(name)!.version,
        updated_at: "2026-11-20T00:00:00Z",
        targets: targets.get(name) ?? [],
      }));
      return json(200, { collection: COLLECTION, key_version: 1, secrets } satisfies VaultStatusResponse);
    }
    if (method === "GET" && path === base)
      return json(200, {
        name: COLLECTION,
        key_version: 1,
        public_key: collectionKey.publicKey,
        my_grant: grant,
      } as Partial<VaultCollectionDetail>);
    const m = new RegExp(`^${base}/secrets/([^/]+)(/.*)?$`).exec(path);
    if (!m) return notFound(`No route for ${method} ${path}`);
    const name = decodeURIComponent(m[1]!);
    const rest = m[2] ?? "";
    if (method === "PUT" && !rest) {
      const { version, wrapped_dek, ciphertext } = body as unknown as VaultVersionResponse;
      versions.set(name, {
        collection: COLLECTION,
        secret: name,
        version,
        key_version: 1,
        wrapped_dek,
        ciphertext,
        grant,
        collection_public_key: collectionKey.publicKey,
      });
      return json(200, { name, version });
    }
    const version = versions.get(name);
    if (!version) return notFound(`"${name}" is not in "${COLLECTION}".`);
    if (method === "GET" && !rest)
      return json(200, { collection: COLLECTION, name, current_version: version.version, versions: [] });
    if (method === "GET" && /^\/versions\/(latest|\d+)$/.test(rest)) return json(200, version);
    const list = targets.get(name) ?? [];
    targets.set(name, list);
    if (method === "GET" && rest === "/targets") return json(200, { targets: list });
    if (method === "POST" && rest === "/targets") {
      const target = newTarget(String(body["address"]), body["plaintext_ok"] === true);
      list.push(target);
      return json(201, target);
    }
    const t = /^\/targets\/([^/]+)(\/deliveries)?$/.exec(rest);
    const target = t ? list.find((x) => x.id === t[1]) : undefined;
    if (t && target && method === "DELETE" && !t[2]) {
      list.splice(list.indexOf(target), 1);
      return json(200, { removed: true });
    }
    if (t && target && method === "POST" && t[2]) {
      deliveries.push({ target: target.address, ...body });
      const record = {
        id: `d${nextId++}`,
        version: Number(body["version"]),
        result: body["result"] as "delivered" | "failed",
        remote_ref: null,
        verified_at: null,
        delivered_at: new Date().toISOString(),
        delivered_by: "dev1",
        note: (body["note"] as string | undefined) ?? null,
      };
      target.latest = record;
      if (record.result === "delivered") target.delivered = record;
      return json(201, target);
    }
    return notFound(`No route for ${method} ${path}`);
  };

  const site = await cliFixture((method, url, body) => route(method, url, body ? JSON.parse(body) : {}));
  giveVaultKey(site, MEMBER, device);
  useProfile(site);
  const bin = join(site.work, "bin");
  mkdirSync(bin);

  return {
    ...site,
    bin,
    deliveries,
    async put(name, value, version = 1) {
      const dek = randomKey();
      versions.set(name, {
        collection: COLLECTION,
        secret: name,
        version,
        key_version: 1,
        wrapped_dek: await wrapTo(collectionKey.publicKey, vaultContext.dataKey(COLLECTION, name, version), dek),
        ciphertext: await seal(
          dek,
          vaultContext.value(COLLECTION, name, version),
          typeof value === "string" ? utf8(value) : value,
        ),
        grant,
        collection_public_key: collectionKey.publicKey,
      });
    },
    serverTarget(name, address) {
      const list = targets.get(name) ?? [];
      list.push(newTarget(address, address.startsWith("envfile:")));
      targets.set(name, list);
    },
    fake(name, script) {
      const path = join(bin, name);
      writeFileSync(path, `#!/bin/sh\n${script}\n`);
      chmodSync(path, 0o755);
    },
  };
}
