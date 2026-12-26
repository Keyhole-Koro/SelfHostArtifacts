// Secrets: those that are handed to somebody by a link, and the vault. The site keeps only what computers and browsers
// have encrypted, so the texts here can be anything.

import { clock } from "../fixed.mjs";
import { DAY, HOUR, PUBLIC } from "../site.mjs";

/** The key of the browser that opens the links, as it tells it to the site: a point on the curve P-256. */
export const KEY = "BN9IOlaTgqLbtlW44HLAcRdCLayJ6lglnymVn4SfwIssix3YR1Q4k7Zo93wLXViaRLWemIEl2iri04T5yS1qTh4";
/** Something sealed for a key, and something sealed with one that both have. */
const FOR = { v: 1, epk: KEY, iv: "A".repeat(16), ct: "c2VhbGVkIGZvciBhIGtleQ" };
const WITH = { v: 1, iv: "B".repeat(16), ct: "c2VhbGVkIHdpdGggYSBrZXk" };

/** Where no value can be delivered to. */
export const WRONG_ADDRESSES = [
  "x",
  "ftp://x/y",
  "gcp://x",
  "gcp://x/y",
  "gcp://harbor-prod/a.b",
  "gcp://harbor-prod/api-key?version=1",
  `gcp://harbor-prod/${"x".repeat(400)}`,
  "circleci://gh/x",
  "circleci://cvs/x/y/z",
  "circleci://gh/a b/ctx/X",
  "circleci://gh/x/c t x/X",
  "circleci://gh/x/ctx/1X",
  "circleci://gh/x/ctx/X?token=prod",
  "github://x/Z",
  "github://x/y y/Z",
  "github://x/y/GITHUB_X",
  "github://x/y/Z?a=b",
  "github://x/y/Z?environment=a/b",
  "github://x/y/Z?&environment",
  "wrangler://x",
  "wrangler://X/y",
  "wrangler://x/a-b",
  "wrangler://x/Y?z",
  "envfile://x#Y",
  "envfile:///x",
];

export default async function secrets(open) {
  const site = open(PUBLIC);
  const { alex, sam, laptop } = await site.everybody();
  await handedOver(site, alex, laptop);
  await vault(site, alex, sam, laptop);
  await site.noteTables("at the end");
}

async function handedOver(site, alex, laptop) {
  const api = (method, path, body) =>
    method === "GET" ? laptop.get(`/api/v1/secrets${path}`) : laptop.send(method, `/api/v1/secrets${path}`, body);
  const make = async (what) => (await api("POST", "", what)).json;
  /** Whoever got the link. The page speaks two languages. */
  const at = (secret, path = "", body, headers = {}) =>
    site.ask("Whoever got the link", body === undefined ? "GET" : "POST", `${new URL(secret.url).pathname}${path}`, {
      headers: { origin: site.origin, "cf-connecting-ip": "203.0.113.9", "user-agent": "Browser/1", ...headers },
      body,
    });
  const claim = JSON.stringify({ public_key: KEY });
  const talkative = { "user-agent": "Browser ".repeat(40) };

  // Asked for: whoever opens the link makes a key, and then the secret is sealed for it.
  const asked = await make({ label: "Mail <passwords>", expires_in_hours: 24 });
  await at(asked);
  await at(asked, "", undefined, { "accept-language": "ja,en;q=0.5" });
  await at(asked, "/state");
  await at(asked, "/sealed");
  await api("PUT", `/${asked.id}/sealed`, { envelope: FOR });
  await at(asked, "/claim", claim, { origin: "https://example.org" });
  for (const wrong of ["{", "{}", JSON.stringify({ public_key: "x" }), JSON.stringify({ public_key: "B".repeat(87) })])
    await at(asked, "/claim", wrong);
  await at(asked, "/claim", claim, talkative);
  await at(asked, "/claim", claim);
  await at(asked, "/state");
  await api("GET", `/${asked.id}`);
  await api("PUT", `/${asked.id}/sealed`, {});
  await api("PUT", `/${asked.id}/sealed`, { envelope: FOR });
  await api("PUT", `/${asked.id}/sealed`, { envelope: FOR });
  await at(asked, "/sealed");
  await at(asked, "/sealed");
  await alex.get("/settings/secrets");
  await at(asked, "/received", "", { origin: "https://example.org" });
  await at(asked, "/received", "");
  for (const path of ["", "/state", "/sealed"]) await at(asked, path);
  for (const path of ["/claim", "/received"]) await at(asked, path, claim);
  await api("PUT", `/${asked.id}/sealed`, { envelope: FOR });

  // Shared: the secret is there already, and the first browser that asks for it gets it.
  const shared = await make({ label: "The door", share: WITH });
  await at(shared);
  await at(shared, "/state");
  await at(shared, "/sealed");
  await api("PUT", `/${shared.id}/sealed`, { envelope: FOR });
  await at(shared, "/claim", claim, talkative);
  await at(shared, "/claim", claim);
  await at(shared, "/sealed");
  const plain = await make({ label: "By a script", share: WITH });
  await site.ask("A script", "POST", `${new URL(plain.url).pathname}/claim`, {
    headers: { origin: site.origin },
    body: claim,
  });
  await api("GET", `/${plain.id}`);

  // Taken back, by the computer and by the owner, or too late.
  const mine = await make({ label: "Taken back" });
  await api("DELETE", `/${mine.id}`);
  await api("DELETE", `/${mine.id}`);
  const owners = await make({ label: "Taken back by the owner" });
  await alex.post(`/settings/secrets/${owners.id}/delete`, {});
  await alex.post(`/settings/secrets/${owners.id}/delete`, {});
  const late = await make({ label: "Too late", expires_in_hours: 1 });
  clock.now += 2 * HOUR;
  await at(late);
  await at(late, "/state");
  await api("PUT", `/${late.id}/sealed`, { envelope: FOR });
  for (const wrong of [{}, { label: " " }, { label: "x", expires_in_hours: 169 }, { label: "x", share: { v: 2 } }])
    await make(wrong);
  for (const path of ["", "?limit=2", "/nothing"]) await api("GET", path);
  await api("PUT", "/nothing/sealed", {});
  await api("DELETE", "/nothing");
  for (const link of ["/secret/short", `/secret/${"x".repeat(43)}`]) await site.nobody.get(link);
  await alex.get("/settings/secrets");
  // What is left of them after a while.
  clock.now += 3 * DAY;
  await site.cleanUp();
  await api("GET", "");
  clock.now += 31 * DAY;
  await site.cleanUp();
  await api("GET", "");
}

async function vault(site, alex, sam, laptop) {
  await alex.signIn();
  const desk = await site.computer("desk", alex);
  const strange = await site.computer("strange-laptop", alex);
  const ask = (computer, method, path, body) =>
    method === "GET" ? computer.get(`/api/v1/vault${path}`) : computer.send(method, `/api/v1/vault${path}`, body);
  const api = (method, path, body) => ask(laptop, method, path, body);

  // Nobody has a key.
  for (const path of ["/members", "/owner", "/collections", "/collections/prod", "/collections/a%20b"])
    await api("GET", path);
  await api("POST", "/collections", { name: "prod", public_key: KEY, grants: [{ member_id: "x", envelope: FOR }] });
  await api("PUT", "/owner", { public_key: KEY, wraps: [] });
  const owner = (await api("PUT", "/owner", { public_key: KEY, wraps: [{ wrapped_by: "recovery", envelope: WITH }] }))
    .json;
  await api("PUT", "/owner", {
    public_key: KEY,
    wraps: [{ wrapped_by: "recovery", envelope: { ...WITH, ct: "b3RoZXI" } }],
  });
  await api("PUT", "/owner", { public_key: `B${"A".repeat(86)}`, wraps: [{ wrapped_by: "recovery", envelope: WITH }] });
  await api("GET", "/owner");
  const me = (await api("PUT", "/members/me", { public_key: `B${"L".repeat(86)}` })).json;
  await api("PUT", "/members/me", { public_key: `B${"L".repeat(86)}` });
  for (const wrong of [{ public_key: "x" }, "{"]) await api("PUT", "/members/me", wrong);
  const other = (await ask(desk, "PUT", "/members/me", { public_key: `B${"D".repeat(86)}` })).json;

  // A collection, and who may open it.
  const grants = (...members) => members.map((member_id) => ({ member_id, envelope: FOR }));
  const both = grants(me?.id, owner?.member_id);
  for (const given of [
    both,
    both,
    grants(me?.id),
    grants(owner?.member_id),
    grants(me?.id, owner?.member_id, "nobody"),
  ])
    await api("POST", "/collections", { name: "prod", public_key: KEY, grants: given });
  await api("POST", "/collections", { name: "a b", public_key: KEY, grants: both });
  await ask(desk, "GET", "/collections");
  await ask(desk, "GET", "/collections/prod/secrets");
  await ask(strange, "GET", "/collections/prod/secrets");
  await ask(strange, "POST", "/collections", { name: "mine", public_key: KEY, grants: both });
  await ask(desk, "POST", "/collections/prod/grants", { key_version: 1, member_id: me?.id, envelope: FOR });
  await api("POST", "/collections/prod/grants", { key_version: 2, member_id: other?.id, envelope: FOR });
  await api("POST", "/collections/prod/grants", { key_version: 1, member_id: "nobody", envelope: FOR });
  await api("POST", "/collections/prod/grants", { key_version: 1, member_id: other?.id, envelope: FOR });
  await api("GET", "/collections/prod/owner-grant");

  // A computer that has lost its key makes another, and has to be let in again.
  await ask(desk, "PUT", "/members/me", { public_key: `B${"E".repeat(86)}` });
  await ask(desk, "GET", "/collections/prod/secrets");
  await api("POST", "/collections/prod/grants", { key_version: 1, member_id: other?.id, envelope: FOR });

  // Values, and the ledger about them.
  const put = (name, more, by = laptop) =>
    ask(by, "PUT", `/collections/prod/secrets/${name}`, {
      version: 1,
      key_version: 1,
      wrapped_dek: FOR,
      ciphertext: WITH,
      ...more,
    });
  await put("API_KEY", { description: "For the ferry", used_by: "timetable" });
  await put("API_KEY", { version: 1 });
  await put("API_KEY", { version: 2, key_version: 2 });
  await put("API_KEY", { version: 2 }, strange);
  await put("TOKEN", { used_by: " timetable " });
  await put("a%20b");
  await put("LONG", { description: "x".repeat(201) });
  await api("PATCH", "/collections/prod/secrets/API_KEY", { description: " For all ", used_by: " nothing " });
  await api("PATCH", "/collections/prod/secrets/API_KEY", { description: null });
  await api("PATCH", "/collections/prod/secrets/NONE", {});
  await api("PATCH", "/collections/prod/secrets/API_KEY", { used_by: 5 });
  for (const path of [
    "/collections",
    "/collections/prod",
    "/collections/prod/secrets",
    "/collections/prod/secrets/API_KEY",
    "/collections/prod/secrets/NONE",
  ])
    await api("GET", path);
  for (const version of ["latest", "1", "3", "x"])
    await api("GET", `/collections/prod/secrets/API_KEY/versions/${version}`);
  await ask(desk, "GET", "/collections/prod/secrets/API_KEY/versions/latest");
  await api("DELETE", "/collections/prod/secrets/API_KEY/versions/1");
  await api("DELETE", "/collections/prod/secrets/API_KEY/versions/1");
  await api("DELETE", "/collections/prod/secrets/API_KEY/versions/x");
  await api("GET", "/collections/prod/secrets/API_KEY/versions/1");

  // Where values are delivered to.
  const target = async (address, more) =>
    (await api("POST", "/collections/prod/secrets/API_KEY/targets", { address, ...more })).json?.id;
  await api("POST", "/collections/prod/secrets/NONE/targets", { address: "gcp://harbor-prod/api-key" });
  const places = [];
  for (const address of [
    " gcp://harbor-prod/api-key ",
    "circleci://gh/my-org/ctx/API_KEY?token=prod/TOKEN",
    "circleci://0a1b2c3d-0000-4000-8000-000000000000/ctx/API_KEY",
    "github://my-org/app/API_KEY?environment=blue%20sky",
    "wrangler://ferry/API_KEY?config=a%2Fb.toml&cwd=%2Fsrv",
    "envfile:///srv/ferry/.env#API_KEY",
  ])
    places.push(await target(address, { plaintext_ok: address.startsWith("envfile") }));
  await target("gcp://harbor-prod/api-key");
  for (const wrong of WRONG_ADDRESSES) await target(wrong);
  await target("envfile:///srv/ferry/.env#API_KEY");
  const deliver = (id, delivery) => api("POST", `/collections/prod/secrets/API_KEY/targets/${id}/deliveries`, delivery);
  await deliver(places[0], { version: 2, result: "delivered", remote_ref: "7", verified: true });
  await deliver(places[0], { version: 2, result: "failed", note: "no access" });
  await deliver(places[5], { version: 1, result: "delivered" });
  await deliver(places[0], { version: 9, result: "delivered" });
  await deliver(places[0], {});
  await deliver("nothing", { version: 1, result: "delivered" });
  await api("GET", "/collections/prod/status");
  await api("GET", "/collections/prod/secrets/API_KEY/targets");
  await api("DELETE", `/collections/prod/secrets/API_KEY/targets/${places[1]}`);
  await api("DELETE", `/collections/prod/secrets/API_KEY/targets/${places[1]}`);

  // A computer is no longer trusted, so the key is replaced.
  await api("DELETE", "/collections/prod/grants/nobody");
  await api("DELETE", `/collections/prod/grants/${owner?.member_id}`);
  await api("DELETE", `/collections/prod/grants/${other?.id}`);
  const plan = (await api("GET", "/collections/prod/rotation")).json;
  const versions = plan?.versions?.map(({ secret, version }) => ({
    secret,
    version,
    wrapped_dek: { ...FOR, ct: "YWdhaW4" },
  }));
  const rotate = (more) =>
    api("POST", "/collections/prod/rotate", { key_version: 2, public_key: KEY, grants: both, versions, ...more });
  await rotate({ versions: [] });
  await rotate({ key_version: 4 });
  await rotate({ grants: grants(me?.id) });
  await rotate();
  await api("GET", "/collections/prod");
  await api("GET", "/collections/prod/secrets/API_KEY/versions/latest");
  await ask(desk, "GET", "/collections/prod/status");
  await rotate({ key_version: 3, grants: [...both, ...grants(other?.id)] });
  await put("LATE", { key_version: 3 });
  for (const name of ["TOKEN", "API_KEY"]) await api("DELETE", `/collections/prod/secrets/${name}`);
  await alex.get("/settings/devices");
  await alex.post(`/settings/devices/${desk.id}/revoke`, {});
  await api("GET", "/members");
  await ask(desk, "GET", "/members");
  // None of these does anything where nobody can open the collection, or where it is not.
  for (const [method, path] of [
    ["GET", ""],
    ["GET", "/rotation"],
    ["POST", "/rotate"],
    ["GET", "/owner-grant"],
    ["GET", "/status"],
    ["GET", "/secrets"],
    ["PUT", "/secrets/X"],
    ["PATCH", "/secrets/X"],
    ["GET", "/secrets/X"],
    ["DELETE", "/secrets/X"],
    ["GET", "/secrets/X/versions/1"],
    ["DELETE", "/secrets/X/versions/1"],
    ["GET", "/secrets/X/targets"],
    ["POST", "/secrets/X/targets"],
    ["DELETE", "/secrets/X/targets/x"],
    ["POST", "/secrets/X/targets/x/deliveries"],
    ["POST", "/grants"],
    ["DELETE", "/grants/x"],
  ]) {
    for (const name of ["prod", "nowhere"])
      await ask(strange, method, `/collections/${name}${path}`, method === "GET" ? undefined : {});
    for (const way of [path, path.replace("/X", "/a%20b")])
      await api(method, `/collections/prod${way}`, method === "GET" ? undefined : {});
  }
  // A rotation that somebody has broken off.
  await site.change("update vault_versions set key_version = 2");
  await api("GET", "/collections/prod/secrets/LATE/versions/latest");
  await sam.get("/settings");
}
