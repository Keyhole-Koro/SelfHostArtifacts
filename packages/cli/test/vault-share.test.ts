import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { VaultEnvelope, VaultMember, VaultOwner, VaultSealed } from "@rolltop/shared";
import { afterEach, beforeEach, describe, expect, it } from "@rolltop/testing";
import { fingerprint, generateKeyPair } from "../src/crypto.ts";
import { vaultCollections, vaultCreate, vaultGrant } from "../src/vault/collections.ts";
import { vaultKey } from "../src/vault/device-key.ts";
import { vaultDevices } from "../src/vault/members.ts";
import { vaultInit, vaultRecover } from "../src/vault/owner.ts";
import { vaultRevoke } from "../src/vault/rotation.ts";
import { vaultPut } from "../src/vault/secrets.ts";
import { vaultUse } from "../src/vault/use.ts";
import { type CliFixture, cliFixture } from "./cli-fixture.ts";

/**
 * Who can open what: two computers, a recovery key, and a site that keeps what it is sent. The site opens nothing
 * and checks nothing, so that a computer cannot read a value is due to the keys alone.
 */

interface Collection {
  name: string;
  key_version: number;
  public_key: string;
  grants: Record<string, VaultEnvelope>;
  versions: { secret: string; version: number; wrapped_dek: VaultEnvelope; ciphertext: VaultSealed }[];
}
/** All that is ever sent to it. */
interface Sent extends Omit<Collection, "grants"> {
  member_id: string;
  envelope: VaultEnvelope;
  grants: { member_id: string; envelope: VaultEnvelope }[];
  wraps: VaultOwner["wraps"];
  wrapped_dek: VaultEnvelope;
  ciphertext: VaultSealed;
  version: number;
}

let f: CliFixture;
let here: string;
let members: VaultMember[];
let owner: VaultOwner | undefined;
let collections: Record<string, Collection>;

const member = (id: string, more: Partial<VaultMember>): VaultMember => ({
  id,
  kind: "device",
  device_id: id,
  device_name: id,
  public_key: "",
  created_at: "2026-12-01T00:00:00Z",
  revoked_at: null,
  ...more,
});
const grantsOf = (sent: Sent) => Object.fromEntries(sent.grants.map((g) => [g.member_id, g.envelope]));

/** The answer to a request of the computer that is at work, as far as the command looks at it. */
function answer(method: string, path: string, sent: Sent): unknown {
  const [what, name, part, id] = path.split("/");
  const mine = `member-of-${here}`;
  if (what === "members" && method === "PUT") {
    members = [...members.filter((m) => m.id !== mine), member(mine, { device_id: here, device_name: here, ...sent })];
    return members.at(-1);
  }
  if (what === "members") return { members };
  if (what === "owner") {
    if (method === "PUT") {
      owner = { member_id: "the-owner", public_key: sent.public_key, wraps: sent.wraps };
      members.push(member("the-owner", { kind: "owner", device_id: null, device_name: null, ...sent }));
    }
    return owner;
  }
  if (!name) {
    if (method === "POST") collections[sent.name] = { ...sent, key_version: 1, versions: [], grants: grantsOf(sent) };
    return { collections: Object.values(collections).map((c) => ({ name: c.name, readable: mine in c.grants })) };
  }
  const c = collections[name]!;
  if (part === "grants" && method === "POST") c.grants[sent.member_id] = sent.envelope;
  if (part === "grants" && method === "DELETE") return { removed: delete c.grants[id!] };
  if (part === "owner-grant") return { grant: c.grants["the-owner"] ?? null };
  if (part === "rotation") return { ...c, members: members.filter((m) => m.id in c.grants) };
  if (part === "rotate") {
    const versions = sent.versions.map((v, i) => ({ ...c.versions[i]!, wrapped_dek: v.wrapped_dek }));
    collections[name] = { ...sent, name, versions, grants: grantsOf(sent) };
  }
  if (part === "secrets") {
    if (method === "PUT") c.versions.push({ ...sent, secret: id! });
    const version = c.versions.findLast((v) => v.secret === id);
    return (
      version && {
        ...version,
        ...c,
        current_version: version.version,
        collection_public_key: c.public_key,
        grant: c.grants[mine],
      }
    );
  }
  return { ...collections[name], my_grant: c.grants[mine] ?? null };
}

/** From here on, this computer is at work: it has a profile of its own. */
function at(computer: string) {
  here = computer;
  process.env["XDG_CONFIG_HOME"] = join(f.work, computer);
}

beforeEach(async () => {
  [members, owner, collections] = [[], undefined, {}];
  f = await cliFixture((method, url, body) => {
    const json = answer(method, url.replace("/api/v1/vault/", ""), (body ? JSON.parse(body) : {}) as Sent);
    const code = url.endsWith("/owner") ? "no_owner" : "not_found";
    return json ? { json } : { status: 404, json: { error: { code, message: `There is no ${url}.` } } };
  });
  delete process.env["ROLLTOP_PROFILE"];
  for (const computer of ["laptop", "desktop"]) {
    const profile = join(f.work, computer, "rolltop/default");
    cpSync(f.profile, profile, { recursive: true });
    const config = JSON.parse(readFileSync(join(profile, "config.json"), "utf8")) as object;
    writeFileSync(
      join(profile, "config.json"),
      JSON.stringify({ ...config, device_id: computer, device_name: computer }),
    );
  }
  at("laptop");
});
afterEach(() => f.close());

const HARBOR = "harbor-prod";
async function read(collection: string, name: string): Promise<string> {
  const { delivered } = await vaultUse(collection, name, { reveal: true });
  return "value" in delivered ? new TextDecoder().decode(delivered.value) : "";
}

describe("the recovery key", () => {
  it("is made once, and lets a new computer open every collection", async () => {
    const made = await vaultInit();
    expect(made).toMatchObject({ owner_existed: false, device: { device_name: "laptop", store: "file" } });
    expect(await vaultInit()).toEqual({ device: made.device, owner_existed: true });
    for (const collection of [HARBOR, "lantern"]) {
      await vaultCreate(collection);
      await vaultPut(collection, "DOOR", { value: `the door of ${collection}` });
    }

    at("desktop");
    await expect(read(HARBOR, "DOOR")).rejects.toThrow("This device has no vault key yet.");
    await expect(vaultRecover(made.recovery_key!.replace(/^./, (c) => (c === "7" ? "8" : "7")))).rejects.toThrow(
      "The recovery key does not open the owner key.",
    );
    expect(await vaultRecover(made.recovery_key!)).toMatchObject({
      device: { member_id: "member-of-desktop", device_name: "desktop" },
      collections: [HARBOR, "lantern"],
    });
    expect(await read("lantern", "DOOR")).toBe("the door of lantern");
    expect((await vaultRecover(made.recovery_key!)).collections).toEqual([]);
  });

  it("also helps a computer whose grants were made for a key that it does not have any more", async () => {
    const { recovery_key } = await vaultInit();
    for (const collection of [HARBOR, "lantern"]) {
      await vaultCreate(collection);
      await vaultPut(collection, "DOOR", { value: "1234" });
    }
    at("desktop");
    await vaultKey();
    at("laptop");
    for (const collection of [HARBOR, "lantern"]) await vaultGrant(collection, "desktop");
    at("desktop");
    await vaultKey({ replace: true });
    // The site cannot know that.
    expect((await vaultCollections()).collections[0]).toEqual({ name: HARBOR, readable: true });
    const told =
      `This device's grant for "${HARBOR}" could not be opened: it was made for another key than the one that is here. ` +
      `A new one comes from \`rolltop vault recover\` with the recovery key, or from \`rolltop vault grant ${HARBOR} member-of-desktop\` on a device that can open it.`;
    await expect(read(HARBOR, "DOOR")).rejects.toThrow(told);
    await expect(vaultGrant(HARBOR, "laptop")).rejects.toThrow(told);

    at("laptop");
    await vaultGrant(HARBOR, "desktop");
    at("desktop");
    expect(await read(HARBOR, "DOOR")).toBe("1234");
    expect((await vaultRecover(recovery_key!)).collections).toEqual(["lantern"]);
    expect(await read("lantern", "DOOR")).toBe("1234");
  });

  it("tells the owner's key from one that the site names instead", async () => {
    const { recovery_key } = await vaultInit();
    await vaultCreate(HARBOR);
    const genuine = owner!.public_key;
    owner!.public_key = (await generateKeyPair()).publicKey;
    await expect(vaultCreate("lantern")).rejects.toThrow(
      "The site names another key for the owner than this computer knows",
    );
    expect(Object.keys(collections)).toEqual([HARBOR]);
    at("desktop");
    expect((await vaultRecover(recovery_key!)).collections).toEqual([HARBOR]);
    await expect(vaultCreate("lantern")).rejects.toThrow(
      "The site names another key for the owner than this computer knows",
    );
    owner!.public_key = genuine;
    expect((await vaultCreate("lantern")).owner_key).toBe(`fingerprint ${await fingerprint(genuine)}`);
  });

  it("must be there before there is a collection, which nobody could open once this computer is lost", async () => {
    await expect(vaultCreate(HARBOR)).rejects.toThrow("Run `rolltop vault init` once (it prints the recovery key).");
    await expect(vaultRecover("0000")).rejects.toThrow("The vault has no owner key yet.");
    expect(collections).toEqual({});
  });
});

describe("another computer", () => {
  beforeEach(async () => {
    await vaultInit();
    await vaultCreate(HARBOR);
    await vaultPut(HARBOR, "DOOR", { value: "1234" });
  });

  it("reads after a grant, whose fingerprint is the one that it shows itself", async () => {
    at("desktop");
    const { fingerprint } = await vaultKey();
    expect(fingerprint).toMatch(/^\d{4} \d{4} \d{4}$/);
    at("laptop");
    expect(await vaultGrant(HARBOR, "desktop")).toMatchObject({ collection: HARBOR, member: { fingerprint } });
    expect((await vaultDevices()).map((d) => d.fingerprint)).toContain(fingerprint);
    at("desktop");
    expect(await read(HARBOR, "DOOR")).toBe("1234");
  });

  it("does not read after it was revoked, even when the site still gives it all that it had", async () => {
    at("desktop");
    await vaultKey();
    at("laptop");
    await vaultGrant(HARBOR, "desktop");
    const before = structuredClone(collections[HARBOR]!);
    expect(await vaultRevoke(HARBOR, "desktop")).toEqual({
      collection: HARBOR,
      key_version: 2,
      members: 2,
      readers: ["this computer", `the owner key (fingerprint ${await fingerprint(owner!.public_key)})`],
      versions: 1,
      removed: true,
      member: "member-of-desktop",
    });
    expect(await read(HARBOR, "DOOR")).toBe("1234");
    await vaultPut(HARBOR, "DOOR", { value: "5678" });

    at("desktop");
    expect((await vaultCollections()).collections).toEqual([{ name: HARBOR, readable: false }]);
    await expect(vaultGrant(HARBOR, "laptop")).rejects.toThrow(
      `This device cannot open "${HARBOR}". A device that can must run \`rolltop vault grant ${HARBOR} member-of-desktop\`.`,
    );
    const now = collections[HARBOR]!;
    now.grants["member-of-desktop"] = before.grants["member-of-desktop"]!;
    await expect(read(HARBOR, "DOOR")).rejects.toThrow("could not be opened");
    now.key_version = before.key_version;
    await expect(read(HARBOR, "DOOR")).rejects.toThrow("could not be opened");
  });

  it("is named so that it is clear which one is meant", async () => {
    await expect(vaultGrant(HARBOR, "tablet")).rejects.toThrow('No device with a vault key is named "tablet".');
    for (const id of ["tablet-1", "tablet-2"]) members.push(member(id, { device_name: "tablet" }));
    await expect(vaultGrant(HARBOR, "tablet")).rejects.toThrow(
      '"tablet" matches 2 devices. Use the member id: tablet-1 (tablet), tablet-2 (tablet).',
    );
    members.at(-1)!.revoked_at = "2026-12-02T00:00:00Z";
    await expect(vaultGrant(HARBOR, "tablet-2")).rejects.toThrow("No device with a vault key is named");
  });
});

it("a name that cannot be one is refused here, and nothing is sent", async () => {
  for (const [kind, attempt] of [
    ["collection", () => vaultCreate("harbor prod")],
    ["secret", () => vaultPut(HARBOR, "DOOR/KEY", { value: "1234" })],
  ] as const)
    await expect(attempt()).rejects.toThrow(`is not a valid ${kind} name: use letters, digits, - _ .`);
  expect(f.requests).toEqual([]);
});
