// The site of one version, and those who use it: people in browsers, and agents on their computers. It runs on the
// stand-ins for D1 and R2 that the tests have. Everything it answers is noted.

import { createHmac, generateKeyPairSync, sign } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import { Allowance } from "../../packages/worker/test/support/allowance.ts";
import { softPasskey } from "../../packages/worker/test/support/authenticator.ts";
import { openD1 } from "../../packages/worker/test/support/d1.ts";
import { R2 } from "../../packages/worker/test/support/r2.ts";
import { clock, shuffle } from "./fixed.mjs";
import { lines, SECRETS, sha256 } from "./notes.mjs";

export const [SECOND, MINUTE, HOUR, DAY] = [1000, 60_000, 3_600_000, 86_400_000];
export const MB = 1024 * 1024;

/** A picture of one point. */
export const PICTURE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

/** What a deployed site has in place of the settings for development in wrangler.toml. */
export const PUBLIC = { vars: { APP_HOST: "pages.example.com", DEV_LOGIN: "" } };

/** What the Worker prints while it answers, and what else there is to say about an answer. */
let remarks = [];
for (const level of ["log", "warn", "error"])
  console[level] = (...words) => void remarks.push(`The Worker prints: ${words.map(String).join(" ").split("\n")[0]}`);

export class Site {
  /** The Worker, which a version's bundle exports. */
  #worker;
  #notes;
  /** `vars` replace what the version's wrangler.toml says, and `more` are bindings that it does not have. */
  constructor({ worker, config, migrations, notes }, { vars = {}, more = {} } = {}) {
    this.#worker = worker;
    this.#notes = notes;
    this.env = {
      DB: openD1(migrations),
      BLOBS: new R2(),
      PAIR_LIMITER: limiter(config.limit),
      ...config.vars,
      ...SECRETS,
      ...vars,
      ...more,
    };
    const host = this.env.APP_HOST || "localhost:8787";
    this.origin = `${host.startsWith("localhost") ? "http" : "https"}://${host}`;
    this.nobody = new Browser(this, "Nobody");
  }

  /** What the site answers, without a note. */
  async fetch(request) {
    const background = [];
    let [asked, later] = [0, 0]; // what the database still has to do, and what goes on in the background
    const waitUntil = (work) => {
      const done = () => void later--;
      later++;
      background.push(work);
      work.then(done, done);
    };
    const allowance = new Allowance();
    const [DB, BLOBS] = [this.env.DB.forOneRequest(allowance), this.env.BLOBS.forOneRequest(allowance)];
    const batch = DB.batch.bind(DB); // every statement goes through it
    DB.batch = async (statements) => {
      asked++;
      await setImmediate(); // D1 takes a while
      return batch(statements).finally(() => asked--);
    };
    const context = { waitUntil, passThroughOnException() {}, props: {} };
    const answer = await this.#worker.default.fetch(request, { ...this.env, DB, BLOBS }, context);
    // Once it has answered, Cloudflare may stop the Worker. What it did not "await" is lost then.
    if (asked > later) remarks.push("It answers before the database is done.");
    await Promise.all(background);
    return answer;
  }

  /** Asks the site, and notes what it answers. A second passes. A `length` that is null is not told. */
  async ask(who, method, path, { headers = {}, body, length = body && Buffer.byteLength(body) } = {}) {
    if (path === undefined || path.includes("undefined"))
      throw new Error(`An answer before this one lacks what is needed for ${method} ${path}`);
    shuffle(`${who} ${method} ${path} ${clock.now}`);
    const url = new URL(path, this.origin);
    const sent = { ...headers, ...(length != null && { "content-length": String(length) }) };
    const answer = await this.fetch(new Request(url, { method, headers: sent, body: body ?? null }));
    const bytes = Buffer.from(await answer.arrayBuffer());
    const route = this.#routeOf(method, url.pathname);
    if (answer.status < 400) this.#notes.reached.add(route);
    this.#note(route, `${who} ${method} ${path} ${body === undefined ? "" : shown(body)}`.trim(), [
      `${answer.status}`,
      ...[...answer.headers].map(([name, value]) => `${name}: ${value}`),
      "",
      lines(answer.headers.get("content-type") ?? "", bytes),
    ]);
    clock.now += SECOND;
    const text = bytes.toString();
    return { status: answer.status, headers: answer.headers, text, bytes, json: parsed(text) };
  }

  /** What Cloudflare starts once a day. */
  async cleanUp() {
    const background = [];
    shuffle(`cleanup ${clock.now}`);
    await this.#worker.default.scheduled({ cron: "17 3 * * *", scheduledTime: clock.now }, this.env, {
      waitUntil: (work) => void background.push(work),
    });
    await Promise.all(background);
    this.#note("the scheduled cleanup", new Date().toISOString(), []);
    clock.now += SECOND;
  }

  /** Changes the database by hand, for what a site has from an older version or what would take too long to come about. */
  async change(sql, ...values) {
    await this.env.DB.prepare(sql)
      .bind(...values)
      .run();
  }

  /** Notes every row in the database, and every object in the bucket. */
  async noteTables(when) {
    const all = async (sql) => (await this.env.DB.prepare(sql).all()).results;
    const tables = await all("select name, sql from sqlite_master where type = 'table' and name not like 'sqlite_%'");
    const virtual = tables.filter(({ sql }) => /^create virtual/i.test(sql)).map(({ name }) => `${name}_`);
    for (const { name, sql } of tables) {
      if (virtual.some((prefix) => name.startsWith(prefix))) continue;
      // As they were written. A table without row ids keeps them in the order of its key.
      const order = /without rowid$/i.test(sql) ? "" : "order by rowid";
      let rows = (await all(`select * from "${name}" ${order}`)).map((row) => JSON.stringify(row));
      // Whoever signs a request draws the nonce. A command may send several at the same time, which come in any order.
      if (name === "nonces") rows = rows.map((row) => row.replace(/:[\w-]{24}"/, ':…"')).sort();
      this.#notes.addState(`table ${name}`, when, rows.join("\n"));
    }
    const { objects } = await this.env.BLOBS.list();
    this.#notes.addState("the bucket", when, objects.map(({ key, size }) => `${key} ${size}`).join("\n"));
  }

  /** The database as the migrations make it. That they stay as they are matters too: a site has some of them already. */
  async noteSchema(migrations) {
    for (const file of readdirSync(migrations).sort())
      this.#notes.addState("migrations", file, readFileSync(join(migrations, file), "utf8"));
    const { results } = await this.env.DB.prepare("select sql from sqlite_master where sql is not null").all();
    this.#notes.addState("migrations", "what they make", results.map(({ sql }) => sql).join("\n\n"));
  }

  #note(group, about, text) {
    this.#notes.add(group, about, [...text, ...remarks].join("\n"));
    remarks = [];
  }

  /** The route that a request goes to, as the source has it: "GET /a/:id". */
  #routeOf(method, path) {
    const found = this.#worker.app?.router.match(method === "HEAD" ? "GET" : method, path)[0] ?? [];
    const route = found.map(([[, it]]) => it).find((it) => it.method !== "ALL");
    return route ? `${route.method} ${route.path}` : `${method} (no route)`;
  }

  /** Whether the Worker has a route of its own for the request. */
  has(method, path) {
    return !this.#routeOf(method, path).endsWith("(no route)");
  }

  /** The routes that the Worker has, by the alphabet, since their order in the source may change: ["GET", "/a/:id"]. */
  get routes() {
    const all = this.#worker.app.routes.filter(({ method }) => !["ALL", "HEAD"].includes(method));
    return [...new Set(all.map(({ method, path }) => `${method} ${path}`))].sort().map((route) => route.split(" "));
  }

  /** Opens each of the pages as each of the readers. */
  async read(readers, paths) {
    for (const path of paths) for (const reader of readers) await reader.get(path);
  }

  /**
   * Makes each request as those who may not make it: somebody signed out, `others`, and the owner by a page of another
   * site or with a form that is too old. A request is [path, form], or [method, path, body] for one that a script makes.
   */
  async refuse(owner, others, requests) {
    const send = (who, request, how) => (request.length === 3 ? who.call(...request, how) : who.post(...request, how));
    for (const request of requests) {
      for (const who of [this.nobody, ...others]) await send(who, request);
      await send(owner, request, { origin: "https://example.org" });
      await send(owner, request, { csrf: "an old one" });
    }
  }

  // --- Those who use it ---

  /** The first person here: opens the link that `pnpm run deploy` prints, and is the owner then. */
  async owner(name) {
    const link = "the-link-that-the-deploy-script-prints-here";
    await this.env.DB.prepare(
      "insert into invites (token_hash, role, created_by, expires_at) values (?, 'root', null, ?)",
    )
      .bind(sha256(link), new Date(clock.now + DAY).toISOString())
      .run();
    return new Browser(this, name).join(`/invite/${link}`);
  }

  /** Somebody whom the owner invites. */
  async viewer(name, owner) {
    const page = await owner.made("/settings/invites");
    return new Browser(this, name).join(/\/invite\/[\w-]+/.exec(page.text)?.[0]);
  }

  /** A computer that the owner lets publish. */
  async computer(name, owner) {
    const computer = new Computer(this, name);
    const { json } = await this.ask(name, "POST", "/api/v1/devices/pair", computer.introduction());
    await owner.get(`/pair/${json?.code}`);
    await owner.post(`/pair/${json?.code}`, { decision: "approve" });
    computer.id = (await this.ask(name, "GET", `/api/v1/devices/pair/${json?.code}`)).json?.device_id;
    return computer;
  }

  /**
   * Those whom most sessions need: Alex, the owner; Sam, who is invited; Robin, who may change the pages of the project
   * Harbor; the laptop of an agent; and a browser which that laptop has opened, only for looking.
   */
  async everybody() {
    const alex = await this.owner("Alex Kim");
    const sam = await this.viewer("Sam Lee", alex);
    const robin = await this.viewer("Robin Fox", alex);
    const laptop = await this.computer("work-laptop", alex);
    const reader = new Browser(this, "Opened by work-laptop");
    await reader.get(new URL((await laptop.send("POST", "/api/v1/login-links", {})).json?.url).pathname);
    await alex.post("/projects/Harbor/members", { user: robin.id, role: "editor" });
    return { nobody: this.nobody, alex, sam, robin, laptop, reader };
  }

  /** GitHub, which tells of what happens in a repository. `id` is that of the webhook that the site has for it. */
  gitHub(id, event, delivery, more) {
    const secret = createHmac("sha256", this.env.SESSION_SECRET).update(`github-hook\0${id}`).digest("base64url");
    const body = typeof delivery === "string" ? delivery : JSON.stringify(delivery);
    const signature = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
    const headers = { "x-hub-signature-256": signature, "content-type": "application/json" };
    if (event) headers["x-github-event"] = event;
    return this.ask("GitHub", "POST", `/hooks/github/${id}`, { headers, body, ...more });
  }
}

/** A person at the site in a browser, which keeps the cookies. */
export class Browser {
  #cookies = new Map();
  /** What the site writes into its forms, so that no other site can send them. */
  csrf = "";

  constructor(site, name) {
    this.site = site;
    this.name = name;
  }

  async #ask(method, path, headers, body) {
    const cookie = [...this.#cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    const answer = await this.site.ask(this.name, method, path, {
      headers: { ...(cookie && { cookie }), ...headers },
      body,
    });
    for (const line of answer.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(line);
      if (/max-age=0/i.test(line)) this.#cookies.delete(name);
      else this.#cookies.set(name, value);
    }
    this.csrf = /name="csrf" (?:value|content)="([^"]+)"/.exec(answer.text)?.[1] ?? this.csrf;
    return answer;
  }

  get(path, headers = {}) {
    return this.#ask("GET", path, { "sec-fetch-site": "none", ...headers });
  }

  /** Sends a form of the site. A field may have several values. */
  post(path, form, { origin = this.site.origin, csrf = this.csrf } = {}) {
    const headers = { origin, "content-type": "application/x-www-form-urlencoded" };
    const fields = Object.entries({ csrf, ...form }).flatMap(([name, values]) =>
      [values].flat().map((value) => [name, value]),
    );
    return this.#ask("POST", path, headers, new URLSearchParams(fields).toString());
  }

  /**
   * Asks for something that only versions from 1.0 on have a route for; the others are not asked. No time passes with
   * it, so that what follows happens at the same moments in both.
   */
  async also(path, form) {
    if (!this.site.has(form ? "POST" : "GET", path)) return undefined;
    const answer = await (form ? this.post(path, form) : this.get(path));
    clock.now -= SECOND;
    return answer;
  }

  /**
   * Sends the form that makes a link for somebody to take along, and gives the screen that shows the link. That was the
   * answer itself; since 1.0 the answer leads to a screen with an address of its own.
   */
  async made(path) {
    const answer = await this.post(path, {});
    const to = answer.status === 303 && answer.headers.get("location");
    return to ? this.also(to) : answer;
  }

  /** What a script of the site sends: JSON, or the bytes of a file. */
  call(method, path, body, { origin = this.site.origin, csrf = this.csrf, agent = "" } = {}) {
    const file = body instanceof Uint8Array;
    const type = file ? "application/octet-stream" : "application/json";
    const headers = { origin, "x-csrf": csrf, "content-type": type, ...(agent && { "user-agent": agent }) };
    return this.#ask(method, path, headers, file ? body : JSON.stringify(body));
  }

  /** Opens an invite and makes a passkey, with which one is signed in. */
  async join(invite) {
    await this.get(invite);
    const options = await this.call("POST", `${invite}/options`, { name: this.name });
    shuffle(`the passkey of ${this.name}`);
    this.passkey = await softPasskey();
    const response = options.json?.challenge && (await this.passkey.register(options.json, this.site.origin));
    await this.call("POST", `${invite}/verify`, { response });
    await this.get("/account");
    this.id = Buffer.from(options.json?.user?.id ?? "", "base64url").toString();
    return this;
  }

  /**
   * Signs in with the passkey made by joining, `after` some time. `at` is the site that the browser is at. Somebody is
   * `known` whose finger or number the passkey has asked for.
   */
  async signIn({ next = "/", after = 0, passkey = this.passkey, at = this.site.origin, known = true } = {}) {
    const options = await this.call("POST", "/auth/passkey/login/options", {});
    const response = options.json?.challenge && (await passkey.authenticate(options.json, at, known));
    clock.now += after;
    await this.call("POST", `/auth/passkey/login/verify?next=${encodeURIComponent(next)}`, { response });
    await this.get("/account");
  }

  /** Makes another passkey, for the account that is signed in. `more` replaces parts of what the browser tells of it. */
  async addPasskey(agent, { known = true, ...more } = {}) {
    const options = await this.call("POST", "/account/passkeys/options", {});
    shuffle(`another passkey of ${this.name} ${clock.now}`);
    const passkey = await softPasskey();
    const made = options.json?.challenge && (await passkey.register(options.json, this.site.origin, known));
    const response = made && { ...made, response: { ...made.response, ...more } };
    const answer = await this.call("POST", "/account/passkeys/verify", { response }, { agent });
    if (answer.status < 400) this.passkey = passkey;
  }
}

/** A computer with a key of its own, which signs what its agents send. */
export class Computer {
  #keys;

  constructor(site, name) {
    this.site = site;
    this.name = name;
    shuffle(`the key of ${name}`);
    this.#keys = generateKeyPairSync("ed25519");
  }

  introduction(name = this.name) {
    const public_key = this.#keys.publicKey.export({ format: "jwk" }).x;
    return { headers: { "content-type": "application/json" }, body: JSON.stringify({ name, public_key }) };
  }

  /**
   * Signs a request the way packages/shared/src/signature.ts says. `wrong` replaces parts of the signature, and with
   * `untold` in it the hash of the body is not told.
   */
  #signed(method, path, body, wrong = {}) {
    const hash = wrong.hash ?? sha256(body ?? "");
    const {
      key = this.id,
      ts = Math.floor(clock.now / SECOND),
      nonce = `${method}-${sha256(path + ts).slice(0, 20)}`,
    } = wrong;
    const sig =
      wrong.sig ??
      sign(null, Buffer.from([method, path, ts, nonce, hash].join("\n")), this.#keys.privateKey).toString("base64url");
    return {
      authorization: `Artifact-Sig key=${key},ts=${ts},nonce=${nonce},sig=${sig}`,
      ...(!wrong.untold && { "x-artifact-content-sha256": hash }),
    };
  }

  get(path, wrong) {
    return this.site.ask(this.name, "GET", path, { headers: this.#signed("GET", path, undefined, wrong) });
  }

  /** Sends JSON, or a text or bytes as they are. */
  send(method, path, value, { length, ...wrong } = {}) {
    const plain = typeof value === "string" || value instanceof Uint8Array;
    const body = value === undefined || plain ? value : JSON.stringify(value);
    const headers = {
      ...this.#signed(method, path, body, wrong),
      "content-type": plain ? "application/octet-stream" : "application/json",
    };
    return this.site.ask(this.name, method, path, { headers, body, length });
  }

  /** Sends a file. */
  put(sha, file, wrong) {
    return this.send("PUT", `/api/v1/blobs/${sha}`, file, wrong);
  }

  /** Sends the files that the site does not have yet. Gives what a manifest says of them. */
  async upload(files) {
    const hashes = Object.fromEntries(Object.entries(files).map(([path, file]) => [path, sha256(file)]));
    const { json } = await this.send("POST", "/api/v1/blobs/check", { hashes: Object.values(hashes) });
    for (const [path, file] of Object.entries(files))
      if (json?.missing?.includes(hashes[path])) await this.put(hashes[path], file);
    return Object.fromEntries(Object.entries(hashes).map(([path, hash]) => [path, `sha256:${hash}`]));
  }

  /** Publishes a page, or with an id another version of it. Gives its id. */
  async publish(title, files, { id, ...more } = {}) {
    const [entry] = Object.keys(files);
    const manifest = { title, entry, files: await this.upload(files), ...more };
    const { json } = await this.send(
      id ? "PUT" : "POST",
      id ? `/api/v1/artifacts/${id}` : "/api/v1/artifacts",
      manifest,
    );
    return id ?? json?.id;
  }
}

/** Lets each key through so many times in a minute. */
function limiter(limit) {
  const seen = new Map();
  return {
    async limit({ key }) {
      const slot = `${key} ${Math.floor(clock.now / MINUTE)}`;
      seen.set(slot, (seen.get(slot) ?? 0) + 1);
      return { success: seen.get(slot) <= limit };
    },
  };
}

/** A body in the title of a note. The answer is what counts, so a long one is cut. */
function shown(body) {
  if (typeof body !== "string") return `(${body.length} bytes)`;
  const form = /^csrf=[^&]*&?(.*)$/.exec(body)?.[1];
  const text = (form === undefined ? body : decodeURIComponent(form.replaceAll("+", " "))).replace(/\s+/g, " ").trim();
  return text.length > 120 ? `${text.slice(0, 120)}…` : text;
}

/** The token in what a page or a script is told to load: /c/<token>/... */
export const tokenIn = (answer) => /\/c\/([\w.-]+)\//.exec(answer.headers.get("location") ?? answer.text)?.[1];

function parsed(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
