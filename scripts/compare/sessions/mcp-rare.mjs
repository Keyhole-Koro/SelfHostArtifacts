// What an agent seldom meets: files and sets that are odd, a very long talk, places that no value can go to, keys that
// do not fit any more, and secrets that are gone.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Terminal } from "../commands.mjs";
import { MB, PICTURE, PUBLIC } from "../site.mjs";
import { KEY, WRONG_ADDRESSES } from "./secrets.mjs";

/** What comes when something in front of the site fails. */
const broken = () => new Response("Bad gateway\n", { status: 502 });

export default async function rare(open, version) {
  const site = open(PUBLIC);
  const { alex, laptop } = await site.everybody();
  const at = new Terminal(site, version, "new-laptop");
  await at.pair(alex);
  at.repository("harbor");
  const agent = await at.mcp();
  await written(agent, at, laptop);
  await outside(at);
  await talk(agent, at, laptop);
  await secrets(agent, at, site);
  await vault(agent, at, site, alex, version);
  await otherSites(agent, at);
  await agent.close();
  await site.noteTables("at the end");
}

/** Where there is no repository there is no project either. */
async function outside(at) {
  const { folder } = at;
  at.folder = at.home;
  const agent = await at.mcp();
  for (const tool of ["design", "list", "activity"]) await agent.call(tool);
  await agent.call("publish", { file_path: join(folder, "odd.md") });
  await agent.close();
  at.folder = folder;
}

/** Files and sets that are odd. */
async function written({ call }, at, laptop) {
  const file = (path) => join(at.folder, path);
  const own = { labels: ["design-instructions"] };
  await laptop.publish("How pages look", { "look.md": "# Calm\n" }, own);
  at.write({
    "harbor/odd.html":
      '<title>Caf&#233; &#X41;&#x42; &#0;&#x110000; &nothing; &COPY;</title><a href="https://[">Nowhere</a>\n',
    "harbor/odd.md": "# Odd\n\n[Nowhere](https://[) and <https://[>\n",
    "harbor/site.css": "h1 { color: teal }\n",
  });
  const said = await call("publish", { file_path: file("odd.html") }); // it has not read how pages are to look
  const id = /\/a\/(\w+)/.exec(said)?.[1];
  await call("design");
  await call("publish", { file_path: file("odd.md"), project: "Lantern" });
  await call("publish", { file_path: file("odd.html"), url: id });
  for (const path of [
    "",
    "/site.css",
    "css\\site.css",
    "a:b.css",
    "site.exe",
    "site",
    `${"folder/".repeat(80)}site.css`,
  ])
    await call("publish", { file_path: file("odd.html"), files: { [path]: "site.css" } });
  await call("publish", { file_path: file("odd.html"), files: { "site.css": "." } });
  await laptop.send("DELETE", `/api/v1/artifacts/${id}`);
  await call("publish", { file_path: file("odd.html") }); // by now it is a new page

  const page = (key, more) => ({ key, title: key, entry: `${key}.html`, ...more });
  const [top, north] = [page("top"), page("north", { parent: "top" })];
  at.write({ "harbor/atlas/top.html": "<p>Top</p>\n", "harbor/atlas/north.html": "<p>North</p>\n" });
  for (const set of [
    ["no set"],
    { set: "atlas", pages: [top, { ...north, entry: "north.txt" }] },
    { set: "atlas", pages: [top, { ...north, parent: "south" }, page("south", { parent: "north" })] },
    { set: "atlas", pages: [top, north], source: { repo: "my-org/atlas", commit: "0000001", generator: "make atlas" } },
  ]) {
    at.write({ "harbor/atlas/artifact-set.json": JSON.stringify(set) });
    const made = /https:\S+?\/a\/\w+/.exec(await call("publish", { file_path: file("atlas") }));
    if (made) await call("read", { url: made[0] });
  }
}

/** A long talk, a picture that is gone, and changes of what somebody else has changed meanwhile. */
async function talk({ call }, at, laptop) {
  at.write({ "harbor/large.png": Buffer.alloc(15 * MB + 1), "harbor/crane.png": PICTURE });
  const issue = "HRB-1";
  const gone = `![Gone](/issues/files/${"0".repeat(64)}.png)`;
  await call("issue_create", { title: "Find oil", key: "HRB", body: `For the lantern.\n\n${gone}\n` });
  const say = (body, more) => call("issue_comment", { issue, body, ...more });
  for (const word of ["First", "Second", "Third"]) await say(`${word} ${"word ".repeat(4000)}`);
  const said = /#\S*?(\w{16})/.exec(await say("Last"))?.[1];
  await say("Shall we?", { ask: true });
  await call("issue_read", { issue });
  await call("issue_read", { issue, all_comments: true }, [["GET /api/v1/issues/files/", broken]]);
  await say("It", { edit: said, choices: ["Yes", "No"] });
  await say("Large", { pictures: [join(at.folder, "large.png")] });

  const change = (old, instead) => call("issue_update", { issue, edits: [{ old, new: instead }] });
  await change("", "Something");
  await change("nothing ".repeat(20), "Something");
  await laptop.send("PATCH", `/api/v1/issues/${issue}`, { body: "For the lamp.\n" });
  await change("lamp", "light"); // which it has not read there
  await call("issue_update", { issue, body: "Another text\n" });
  await say("word ".repeat(9_000));
  await call("issue_read", { issue });
  await call("issue_create", { title: "Light it", project: "Lantern", key: "LAN" });
  await call("issue_list", { project: "lantern" });
}

/** Secrets for somebody else, of which there are too many, and which are gone. */
async function secrets({ call }, at, site) {
  const item = (name, value = "1") => ({ name, value });
  const files = {
    "door.env": "DOOR='12 34'\n",
    "quote.env": "DOOR='\n",
    "empty.env": 'DOOR=""\n',
    "many.env": Array.from({ length: 51 }, (_, n) => `KEY_${n}=1`).join("\n"),
    "none.json": '{"items": []}',
    "null.json": '{"items": [null]}',
    "unnamed.json": JSON.stringify({ items: [item(" ")] }),
    "named.json": JSON.stringify({ items: [item("x".repeat(101))] }),
    "long.json": JSON.stringify({ items: [item("DOOR", "x".repeat(4097))] }),
    "large.json": JSON.stringify({ items: ["A", "B", "C", "D", "E"].map((name) => item(name, "x".repeat(4000))) }),
  };
  at.write(files);
  const file = (name) => ({ file_path: join(at.home, name) });
  for (const name of Object.keys(files)) await call("secret_share", { label: "The door", ...file(name) });
  await call("secret_share", { label: "The door", ...file("none.json"), keys: ["DOOR"] });

  /** What whoever got the link does with it. */
  const opens = (link, path, body) =>
    site.ask("Whoever got the link", body ? "POST" : "GET", `${new URL(link).pathname}${path}`, {
      headers: { origin: site.origin, "user-agent": "Browser/1" },
      body,
    });
  const claim = JSON.stringify({ public_key: KEY });
  const made = (said) => [/\b[0-9a-z]{16}\b/, /https:[^\s#]+/].map((what) => what.exec(said)?.[0]);
  const [shared, link] = made(await call("secret_share", { label: "The door", ...file("door.env") }));
  await opens(link, "/claim", claim);
  await call("secret_status", { id: shared });
  await call("secret_delete", { id: shared });

  const [asked, door] = made(await call("secret_request", { label: "Both doors" }));
  at.write({ "doors.env": "DOOR=1234\nSHED=5678\n" });
  await opens(door, "/claim", claim);
  await call("secret_send", { id: asked, ...file("doors.env") });
  await call("secret_send", { id: asked, ...file("doors.env") });
  await opens(door, "/sealed");
  await call("secret_status", { id: asked });
  await opens(door, "/received", " ");
  await call("secret_status", { id: asked });
  await call("secret_send", { id: asked, ...file("doors.env") });
  await call("secret_delete", { id: asked });
}

/** A site that cannot be reached, one with something in front of it that fails, an older one and a newer one. */
async function otherSites({ call }, at) {
  const file_path = join(at.home, "door.env");
  await call("list", {}, [["GET /api/v1/artifacts", () => Response.error()]]);
  await call("list", {}, [["GET /api/v1/artifacts", broken]]);
  await call("design", {}, [["GET /api/v1/design", () => new Response("Not here", { status: 404 })]]);
  const older = ({ mode: _, ...made }) => Response.json(made, { status: 201 });
  await call("secret_share", { label: "The door", file_path }, [["POST /api/v1/secrets", older]]);
  const newer = ({ pages: [top, north], ...made }) => {
    const pages = [
      { ...top, status: "renamed", source: { ...top.source, commit: "0000000" } },
      { ...north, source: null },
    ];
    return Response.json({ ...made, pages });
  };
  await call("publish", { file_path: join(at.folder, "atlas") }, [["POST /api/v1/sets", newer]]);
  at.write({ ".config/artifact/default/config.json": "{" });
  await call("list");
}

/** Places that no value can go to, others that say little, and keys that do not fit. */
async function vault({ call }, at, site, alex, version) {
  await call("vault_devices"); // nobody has a key yet
  const other = new Terminal(site, version, "old-desktop");
  await other.pair(alex);
  await at.run("vault init");
  for (const name of ["harbor", "lantern"]) await call("vault_create", { name });
  await call("vault_status", { collection: "lantern" });
  await other.run("vault create ferry"); // which only that computer can read
  await call("vault_list");
  await call("vault_grant", { collection: "ferry", device: "new-laptop" });

  const mail = { collection: "harbor", name: "MAIL" };
  const put = (text, more, meanwhile) => {
    at.write({ value: text });
    return call("vault_put", { ...mail, file_path: join(at.home, "value"), ...more }, meanwhile);
  };
  await put('an "odd" value # with all of it');
  await put("two\nlines", { name: "LINES" });
  const path = "/api/v1/vault/collections/harbor/secrets/MAIL";
  const another = () => other.run("vault put harbor MAIL --generate");
  await another();
  await call("vault_grant", { collection: "harbor", device: "old-desktop" });
  await put("as they both write", {}, [[`GET ${path}`, another]]);
  await put("as the lock is changed", {}, [[`GET ${path}`, () => other.run("vault rotate harbor")]]);

  const target = (given, meanwhile) => call("vault_target", { ...mail, ...given }, meanwhile);
  for (const add of WRONG_ADDRESSES) await target({ add });
  const here = `envfile://${at.home}/.env#MAIL`;
  await target({ add: here, plaintext_ok: true });
  await target({ add: `envfile://${at.home}/.env#LINES`, plaintext_ok: true, name: "LINES" });
  at.write({ "harbor/mail/wrangler.toml": "" });
  for (const add of [
    "gcp://my-project/mail",
    "github://my-org/harbor/MAIL",
    "circleci://0a1b2c3d-0000-4000-8000-000000000000/deploy/MAIL?token=harbor/MAIL",
    "wrangler://harbor-mail/MAIL?config=wrangler.toml&cwd=mail",
  ])
    await target({ add });

  // Those places say little, or something else than usual, or are not there.
  const push = (...only) =>
    call("vault_push", { collection: "harbor", apply: true, force: true, ...(only.length && { only }) });
  at.elsewhere = (request) => {
    const items = new URL(request.url).pathname.endsWith("/context") ? [{ id: "context-1", name: "deploy" }] : [];
    return Response.json({ items, next_page_token: null });
  };
  at.says = {
    "gcloud secrets versions add": "Done.\n",
    "gh secret set": "",
    "gh secret list": "MAIL",
    "wrangler secret put": "",
    "wrangler secret list": "MAIL",
  };
  await push();
  await target({});
  at.elsewhere = undefined;
  at.says = {
    "gcloud secrets versions add": "Created version [3] of the secret [mail].\n",
    "gcloud secrets versions access": { err: "PERMISSION_DENIED\n", code: 1 },
    "gh secret set": { code: 1 },
    "wrangler secret put": { out: "No such Worker\n", code: 1 },
  };
  await push("gcp", "github", "wrangler", "circleci");
  at.has("gh");
  await push("gcp");
  await put("a newer one");
  await push("github");
  await call("vault_status", { collection: "harbor" });
  await target({ remove: here }, [
    [`GET ${path}/targets`, () => site.change("update vault_targets set removed_at = '2027-03-01'")],
  ]);

  // Two computers have the same name, and nobody trusts them any more.
  const use = () => call("vault_use", { ...mail, into: { file_path: join(at.home, "out") } });
  await site.change("update devices set name = 'old-desktop'");
  await call("vault_grant", { collection: "harbor", device: "old-desktop" });

  // What this computer has of its key is damaged, or was written by an older version.
  const [key, config] = ["vault-key.json", "config.json"].map((name) => `.config/artifact/default/${name}`);
  const own = readFileSync(join(at.home, key), "utf8");
  for (const wrong of ["{", "{}", '{"kty": "EC", "crv": "P-256", "d": "A"}']) {
    at.write({ [key]: wrong });
    await use();
  }
  const { vault_member_id: _, ...older } = JSON.parse(readFileSync(join(at.home, config), "utf8"));
  at.write({ [key]: own, [config]: JSON.stringify(older) });
  await use();
  // And so is what the site has.
  for (const [table, what] of [
    ["vault_versions", "ciphertext"],
    ["vault_grants", "envelope"],
  ])
    for (const [part, now] of [
      ["$.iv", "A".repeat(16)],
      ["$.v", 2],
    ]) {
      await site.change(`update ${table} set ${what} = json_set(${what}, ?, ?)`, part, now);
      await use();
    }
  await site.change("update vault_members set revoked_at = '2027-03-01' where kind = 'device'");
  await call("vault_devices");
}
