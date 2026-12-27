import { type VaultRotationPlan, vaultContext } from "@rolltop/shared";
import { afterEach, beforeEach, describe, expect, it } from "@rolltop/testing";
import { utf8 } from "../src/bytes.ts";
import { fingerprint, generateKeyPair, importPrivateKey, randomKey, unwrapWith, wrapTo } from "../src/crypto.ts";
import { vaultRevoke, vaultRotate } from "../src/vault/rotation.ts";
import { type CliFixture, cliFixture, useProfile } from "./cli-fixture.ts";
import { giveVaultKey } from "./vault-fixture.ts";

/** One collection, as the site keeps it. What another computer does in between is in `refuse`. */
const NAME = "harbor-prod";
const PATH = `/api/v1/vault/collections/${NAME}`;

interface Rotation {
  key_version: number;
  public_key: string;
  grants: { member_id: string }[];
  versions: { secret: string; secret_id?: string; version: number; wrapped_dek: Parameters<typeof unwrapWith>[3] }[];
}

let f: CliFixture;
let sent: Rotation[];
let members: { id: string; device_name: string | null; kind: "device" | "owner"; public_key: string }[];
let values: VaultRotationPlan["versions"];
let refuse: { code: string; change: () => void }[];
/** How many of the next plans are already for the key after the one the collection was read with. */
let plansAhead: number;
let collectionKey: Awaited<ReturnType<typeof generateKeyPair>>;

/** What is said of a member's key. */
const seen = async (id: string) => `fingerprint ${await fingerprint(members.find((m) => m.id === id)!.public_key)}`;

const deks = new Map<string, Uint8Array>();
async function value(secret: string, version: number) {
  const dek = randomKey();
  deks.set(`${secret}@${version}`, dek);
  return {
    secret,
    secret_id: `id-of-${secret}`,
    version,
    key_version: 1,
    wrapped_dek: await wrapTo(collectionKey.publicKey, vaultContext.dataKey(NAME, secret, version), dek),
  };
}

beforeEach(async () => {
  const [device, phone, owner] = [await generateKeyPair(), await generateKeyPair(), await generateKeyPair()];
  collectionKey = await generateKeyPair();
  members = [
    { id: "owner", device_name: null, kind: "owner", public_key: owner.publicKey },
    { id: "member1", device_name: "laptop", kind: "device", public_key: device.publicKey },
    { id: "member2", device_name: "phone", kind: "device", public_key: phone.publicKey },
  ];
  values = [await value("A", 1)];
  sent = [];
  refuse = [];
  plansAhead = 0;
  const all = [...members];
  const grant = await wrapTo(
    device.publicKey,
    vaultContext.collectionKey(NAME, 1, "member1"),
    utf8(JSON.stringify(collectionKey.privateJwk)),
  );
  f = await cliFixture((method, url, body) => {
    const view = (m: (typeof members)[number]) => ({
      ...m,
      device_id: m.kind === "owner" ? null : `dev-${m.id}`,
      revoked_at: null,
    });
    if (url === "/api/v1/vault/members") return { json: { members: all.map(view) } };
    if (url === "/api/v1/vault/owner")
      return { json: { member_id: "owner", public_key: members[0]!.public_key, wraps: [] } };
    if (method === "GET" && url === PATH)
      return { json: { name: NAME, key_version: 1, public_key: collectionKey.publicKey, my_grant: grant } };
    if (method === "GET" && url === `${PATH}/rotation`)
      return {
        json: {
          key_version: plansAhead-- > 0 ? 2 : 1,
          public_key: collectionKey.publicKey,
          members: members.map(view),
          versions: values,
        },
      };
    if (method === "DELETE" && url === `${PATH}/grants/member2`) {
      members = members.filter((m) => m.id !== "member2");
      return { json: { removed: true } };
    }
    if (method === "POST" && url === `${PATH}/rotate`) {
      sent.push(JSON.parse(body) as Rotation);
      const no = refuse.shift();
      if (!no) return { json: { name: NAME, key_version: 2 } };
      no.change();
      return { status: 409, json: { error: { code: no.code, message: `refused: ${no.code}` } } };
    }
    return { status: 404, json: { error: { code: "not_found", message: `no ${method} ${url}` } } };
  });
  giveVaultKey(f, "member1", device);
  useProfile(f);
});
afterEach(() => f.close());

describe("rolltop vault rotate, while another computer changes the collection", () => {
  it("plans again: a value put meanwhile is wrapped too, and who lost access meanwhile gets no key", async () => {
    const b = await value("B", 1);
    refuse = [
      { code: "versions_missing", change: () => values.push(b) },
      { code: "members_changed", change: () => (members = members.filter((m) => m.id !== "member2")) },
    ];
    expect(await vaultRotate(NAME)).toEqual({
      collection: NAME,
      key_version: 2,
      members: 2,
      readers: [`the owner key (${await seen("owner")}, first seen here)`, "this computer"],
      versions: 2,
    });
    expect(
      sent.map((r) => [
        r.grants
          .map((g) => g.member_id)
          .sort()
          .join(),
        r.versions.map((v) => v.secret).join(),
      ]),
    ).toEqual([
      ["member1,member2,owner", "A"],
      ["member1,member2,owner", "A,B"],
      ["member1,owner", "A,B"],
    ]);
    // Every try makes a key of its own: the one a removed device could have been handed is not used again.
    expect(new Set(sent.map((r) => r.public_key)).size).toBe(3);
  });

  it("plans again when another rotation came between reading the key and reading the plan", async () => {
    plansAhead = 1;
    expect(await vaultRotate(NAME)).toMatchObject({ key_version: 2, versions: 1 });
    expect(sent.map((r) => r.key_version)).toEqual([2]);
    plansAhead = 3;
    await expect(vaultRotate(NAME)).rejects.toThrow(
      `The key of ${NAME} was replaced by another computer at the same moment. Run it again.`,
    );
  });

  it("says for which secret each data key is, so that one put again under the same name does not get it", async () => {
    await vaultRotate(NAME);
    expect(sent[0]!.versions.map((v) => [v.secret, v.secret_id, v.version])).toEqual([["A", "id-of-A", 1]]);
  });

  it("gives up after three tries, with the site's own words", async () => {
    refuse = Array.from({ length: 5 }, () => ({ code: "key_rotated", change: () => undefined }));
    await expect(vaultRotate(NAME)).rejects.toThrow("refused: key_rotated");
    expect(sent).toHaveLength(3);
  });

  it("revoking a device goes on to the new key, also when a value came in between", async () => {
    const b = await value("B", 1);
    refuse = [{ code: "versions_missing", change: () => values.push(b) }];
    expect(await vaultRevoke(NAME, "phone")).toMatchObject({
      removed: true,
      member: "member2",
      members: 2,
      versions: 2,
    });
    expect(
      sent
        .at(-1)!
        .grants.map((g) => g.member_id)
        .sort(),
    ).toEqual(["member1", "owner"]);
    expect(f.requests.filter((r) => r.startsWith("DELETE"))).toHaveLength(1);
  });

  it("says of a device whose grant went that the key it may have copied is still the same, and what to do", async () => {
    refuse = Array.from({ length: 3 }, () => ({ code: "key_rotated", change: () => undefined }));
    await expect(vaultRevoke(NAME, "phone")).rejects.toThrow(
      `The grant of phone for "${NAME}" is taken away, but the key of the collection, which that device may have copied, is not replaced yet: ` +
        `refused: key_rotated Run \`rolltop vault revoke ${NAME} member2\` again.`,
    );
    expect(await vaultRevoke(NAME, "member2")).toMatchObject({ key_version: 2, member: "member2" });
    expect(sent.at(-1)!.grants.map((g) => g.member_id)).not.toContain("member2");
  });

  it("says by name who has the new key, and which is which where two have one name", async () => {
    const [phone] = members.filter((m) => m.id === "member2");
    members.push({ ...phone!, id: "member3" }, { ...phone!, id: "member4", device_name: "this computer" });
    const names = async () => (await vaultRotate(NAME)).readers;
    const [owner, theirs] = [await seen("owner"), await seen("member2")];
    expect(await names()).toEqual([
      `the owner key (${owner}, first seen here)`,
      "this computer (member1)",
      `phone (member2) (${theirs}, first seen here)`,
      `phone (member3) (${theirs}, first seen here)`,
      `this computer (member4) (${theirs}, first seen here)`,
    ]);
    expect((await names())[0]).toBe(`the owner key (${owner})`);
  });

  it("gives nothing to another key than it knows, whoever's the site says that it is", async () => {
    await vaultRotate(NAME);
    const thief = await generateKeyPair();
    for (const [id, whose, otherwise] of [
      ["owner", "the owner key", "Only if the user says that it was, delete "],
      ["member2", "phone", "`rolltop vault grant <collection> member2`"],
    ] as const) {
      const [holder, was] = [members.find((m) => m.id === id)!, await seen(id)];
      const genuine = holder.public_key;
      holder.public_key = thief.publicKey;
      const no = await vaultRotate(NAME).catch((e: Error) => e.message);
      expect(no).toContain(
        `The site names another key for ${whose} than this computer knows: its ${(await seen(id)).replace(" ", " is ")}, and was`,
      );
      expect(no).toContain(was.replace("fingerprint ", ""));
      expect(no).toContain(otherwise);
      holder.public_key = genuine;
    }
    expect(sent).toHaveLength(1);
    await vaultRotate(NAME);
    expect(sent).toHaveLength(2);
  });

  it("another answer is not tried again", async () => {
    refuse = [{ code: "bad_request", change: () => undefined }];
    await expect(vaultRotate(NAME)).rejects.toThrow("refused: bad_request");
    expect(sent).toHaveLength(1);
  });

  it("wraps the same data keys for the new key", async () => {
    await vaultRotate(NAME);
    const old = await importPrivateKey(collectionKey.privateJwk);
    expect(
      await unwrapWith(old, collectionKey.publicKey, vaultContext.dataKey(NAME, "A", 1), values[0]!.wrapped_dek),
    ).toEqual(deks.get("A@1"));
    await expect(
      unwrapWith(old, collectionKey.publicKey, vaultContext.dataKey(NAME, "A", 1), sent[0]!.versions[0]!.wrapped_dek),
    ).rejects.toThrow();
  });
});
