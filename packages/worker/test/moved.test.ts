/** The site has moved to another host. What it answers at the one where it was before. */
import { beforeAll, beforeEach, describe, expect, it } from "@rolltop/testing";
import { base64url, hex, sha256Hex, utf8 } from "../src/core/encoding.ts";
import { hookSecret } from "../src/issues/webhook.ts";
import { type SignOptions, signedFetch, signedRequest } from "./support/helpers.ts";
import { agent, begin, issue, owner, page, wordsOf } from "./support/project.ts";
import { env, ORIGIN, SELF } from "./support/runtime.ts";

const BEFORE = "https://pages.example.com";
const VISIT = { accept: "text/html", "sec-fetch-dest": "document", "sec-fetch-mode": "navigate" };
const SCRIPT = { accept: "text/html", "sec-fetch-dest": "empty", "sec-fetch-mode": "cors" };
let tides: string;

beforeAll(async () => {
  await begin();
  tides = await page("Harbor", "Tide tables");
  await issue("Harbor", "Mend the pier", { key: "HAR" });
});
beforeEach(() => {
  env.FORMER_HOSTS = "pages.example.com";
});

const ask = (path: string, headers: Record<string, string> = {}, more: RequestInit = {}) =>
  SELF.fetch(BEFORE + path, { redirect: "manual", headers, ...more });
const sends = (path: string, body: Record<string, string> | string, headers: Record<string, string> = {}) =>
  ask(
    path,
    { origin: BEFORE, cookie: owner.cookie, ...headers },
    { method: "POST", body: typeof body === "string" ? body : new URLSearchParams(body) },
  );
/** The same request of a computer, at the former address. */
async function signed(method: string, path: string, options: SignOptions = {}): Promise<Response> {
  const request = await signedRequest(agent, method, path, options);
  return SELF.fetch(new Request(BEFORE + path, request), { redirect: "manual" });
}

describe("an address from before", () => {
  it("leads to the same one where the site is now, and no browser keeps that for good", async () => {
    for (const path of [
      "/",
      `/a/${tides}`,
      `/a/${tides}/v/1?find=boat%20house&x=1`,
      "/issues/HAR-1?edit=1",
      "/p/%E6%B8%AF/issues?as=board",
      "/s/abc/def",
      "/invite/abc",
      "/auth/link/abc",
      "/auth/login?next=%2Fa%2Fx",
      "/pair/ABCD",
      "/c/token/index.html",
      "/health",
      "/nothing/like/it",
    ])
      for (const headers of [VISIT, {}]) {
        const res = await ask(path, headers);
        expect([path, res.status, res.headers.get("location")]).toEqual([path, 302, ORIGIN + path]);
        expect(res.headers.get("cache-control")).toBe("no-store");
        expect(res.headers.get("strict-transport-security")).toBeTruthy();
      }
  });

  it("leads there for a download, for a program that says how it asks, and for HEAD", async () => {
    const asked: [Record<string, string>, RequestInit?][] = [
      [{ "sec-fetch-dest": "empty", "sec-fetch-mode": "navigate" }],
      [{ "sec-fetch-mode": "cors" }], // Node's fetch
      [VISIT, { method: "HEAD" }],
    ];
    for (const [headers, more] of asked) {
      const res = await ask("/health", headers, more);
      expect([headers, res.status, res.headers.get("location")]).toEqual([headers, 302, `${ORIGIN}/health`]);
    }
  });

  it("leads nowhere else, whatever it says", async () => {
    for (const path of [
      "//evil.example/x",
      "/\\evil.example",
      "/%2f%2fevil.example",
      "/..//evil.example",
      "/@evil.example",
      "/.evil.example",
      "/?next=https://evil.example",
    ]) {
      const to = (await ask(path)).headers.get("location")!;
      expect(to.startsWith(`${ORIGIN}/`), to).toBe(true);
      expect(new URL(to).origin, path).toBe(ORIGIN);
    }
  });

  it("is none when nothing says so, and neither is any other", async () => {
    const res = await SELF.fetch("https://other.example.com/", { redirect: "manual" });
    expect([res.status, await res.text()]).toEqual([421, "This deployment answers on localhost:8787."]);
    env.FORMER_HOSTS = "";
    expect((await ask("/")).status).toBe(421);
    expect((await ask("/.well-known/webauthn")).status).toBe(421);
    expect((await signedFetch(agent, "GET", "/api/v1/artifacts")).headers.get("x-rolltop-hosts")).toBeNull();
  });
});

describe("a passkey of the former address", () => {
  it("may be used where the site is now: the former address says so", async () => {
    // As Chromium asks for it: a script of a page would be refused.
    const res = await ask("/.well-known/webauthn", { "sec-fetch-dest": "empty", "sec-fetch-mode": "no-cors" });
    expect([res.status, res.headers.get("content-type"), await res.text()]).toEqual([
      200,
      "application/json",
      `{"origins":["${ORIGIN}"]}`,
    ]);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});

describe("programs at the former address", () => {
  it("are answered as before, and with the address that they asked", async () => {
    const read = await signed("GET", `/api/v1/artifacts/${tides}`);
    expect(read.status).toBe(200);
    expect(((await read.json()) as any).url).toBe(`${BEFORE}/a/${tides}`);

    const text = "<h1>Boat</h1>";
    const hash = await sha256Hex(text);
    const put = await signed("PUT", `/api/v1/blobs/${hash}`, {
      body: text,
      headers: { "content-type": "application/octet-stream", "content-length": String(text.length) },
    });
    expect(put.status).toBe(201);
    const manifest = { title: "Boat", entry: "index.html", files: { "index.html": `sha256:${hash}` } };
    const made = await signed("POST", "/api/v1/artifacts", { body: JSON.stringify(manifest) });
    expect(made.status).toBe(201);
    const { id, url } = (await made.json()) as any;
    expect(url).toBe(`${BEFORE}/a/${id}`);

    // An issue names a page by the former address, and is linked with it.
    await signed("PATCH", "/api/v1/issues/HAR-1", { body: JSON.stringify({ links: [{ url }] }) });
    const issue = (await (await signed("GET", "/api/v1/issues/HAR-1")).json()) as any;
    expect(issue.url).toBe(`${BEFORE}/issues/HAR-1`);
    expect(issue.links).toEqual([{ url, title: "Boat", kind: "page" }]);
    const now = (await (await signedFetch(agent, "GET", "/api/v1/issues/HAR-1")).json()) as any;
    expect(now.links).toEqual([{ url: `${ORIGIN}/a/${id}`, title: "Boat", kind: "page" }]);
    const said = await signed("POST", "/api/v1/issues/HAR-1/comments", { body: JSON.stringify({ body: "Seen" }) });
    expect(((await said.json()) as any).url).toMatch(/^https:\/\/pages\.example\.com\/issues\/HAR-1#c-/);
  });

  it("bring what GitHub tells", async () => {
    const { id } = (await (
      await signed("POST", "/api/v1/issues/hooks", {
        body: JSON.stringify({ source: "https://github.com/o/app.git", project: "Harbor" }),
      })
    ).json()) as any;
    await env.DB.prepare("update issue_hooks set approved_at = ? where id = ?")
      .bind(new Date().toISOString(), id)
      .run();
    const body = JSON.stringify({ zen: "Keep it logically awesome." });
    const secret = utf8(await hookSecret(env.SESSION_SECRET, id));
    const key = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const signature = `sha256=${hex(new Uint8Array(await crypto.subtle.sign("HMAC", key, utf8(body))))}`;
    const res = await ask(
      `/hooks/github/${id}`,
      { "x-github-event": "ping", "x-hub-signature-256": signature, "content-type": "application/json" },
      { method: "POST", body },
    );
    expect([res.status, await res.json()]).toEqual([200, { ok: true, result: "connected" }]);
  });

  it("hear on every answer, also on a refusal, where the site is and was", async () => {
    const hosts = "localhost:8787, pages.example.com";
    for (const res of [
      await signed("GET", "/api/v1/artifacts"),
      await signedFetch(agent, "GET", "/api/v1/artifacts"),
      await signed("GET", "/api/v1/artifacts/0000000000000000"),
      await ask("/api/v1/artifacts"),
    ])
      expect([res.status, res.headers.get("x-rolltop-hosts")]).toEqual([res.status, hosts]);
  });

  it("have a request taken once, whichever address it goes to", async () => {
    const nonce = base64url(crypto.getRandomValues(new Uint8Array(16)));
    expect((await signed("GET", "/api/v1/artifacts", { nonce })).status).toBe(200);
    expect((await signedFetch(agent, "GET", "/api/v1/artifacts", { nonce })).status).toBe(401);
    expect((await signed("GET", "/api/v1/artifacts", { nonce })).status).toBe(401);
  });

  it("can be paired there, and GitHub is heard", async () => {
    const pair = await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]);
    const public_key = base64url(
      new Uint8Array((await crypto.subtle.exportKey("raw", (pair as CryptoKeyPair).publicKey)) as ArrayBuffer),
    );
    const asked = await ask(
      "/api/v1/devices/pair",
      { "content-type": "application/json" },
      { method: "POST", body: JSON.stringify({ name: "desk", public_key }) },
    );
    expect(asked.status).toBe(201);
    expect(((await asked.json()) as any).approve_url).toContain(`${BEFORE}/`);
    // No webhook has this id: it is refused by its name, and not led on.
    const news = await ask("/hooks/github/none", {}, { method: "POST", body: "{}" });
    expect(news.headers.get("location")).toBeNull();
    expect([401, 404]).toContain(news.status);
  });
});

describe("a secret that was handed over with a link of the former address", () => {
  it("is read there: the key to it is in that browser, under that address", async () => {
    const made = await signed("POST", "/api/v1/secrets", { body: JSON.stringify({ label: "Harbour gate" }) });
    const { url } = (await made.json()) as any;
    expect(url).toMatch(/^https:\/\/pages\.example\.com\/secret\//);
    const { pathname } = new URL(url);
    const screen = await ask(pathname, VISIT);
    expect(screen.status).toBe(200);
    expect(await screen.text()).toContain("Harbour gate");
    expect(screen.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(await (await ask(`${pathname}/state`, SCRIPT)).json()).toMatchObject({ status: "waiting" });
    const keys = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
    const raw = (await crypto.subtle.exportKey("raw", (keys as CryptoKeyPair).publicKey)) as ArrayBuffer;
    const claim = (origin: string) =>
      ask(
        `${pathname}/claim`,
        { ...SCRIPT, origin, "content-type": "application/json" },
        { method: "POST", body: JSON.stringify({ public_key: base64url(new Uint8Array(raw)) }) },
      );
    expect((await claim(ORIGIN)).status).toBe(403);
    expect((await claim(BEFORE)).status).toBe(200);
  });
});

describe("a tab that was open when the site moved", () => {
  const MOVED = "This site has moved to localhost:8787, so nothing was";

  it("is told so in answer to its scripts, with where the site is now", async () => {
    const asked: [string, RequestInit][] = [
      ["/", {}],
      ["/issues/HAR-1/pulse", {}],
      ["/issues/HAR-1", { method: "POST", body: new URLSearchParams({ state: "done" }) }],
      [`/a/${tides}/presence`, { method: "DELETE" }],
    ];
    for (const [path, more] of asked) {
      const res = await ask(path, { ...SCRIPT, origin: BEFORE, cookie: owner.cookie }, more);
      expect([path, res.status]).toEqual([path, 410]);
      expect(res.headers.get("x-refused")).toBe("moved");
      expect(res.headers.get("x-moved")).toBe(ORIGIN);
      expect(res.headers.get("x-about")).toBeNull();
      expect(res.headers.get("cache-control")).toContain("no-store");
      expect(await res.json()).toEqual({ error: `${MOVED} changed.` });
    }
    expect((await (await signedFetch(agent, "GET", "/api/v1/issues/HAR-1")).json()) as any).toMatchObject({
      state: "todo",
    });
  });

  it("is told that what was written is still there, when something was", async () => {
    const bodies: [string, string | Record<string, string>][] = [
      ["application/x-www-form-urlencoded", { csrf: "x", body: "The tide is late." }],
      ["application/json", JSON.stringify({ base_version: 1, markdown: "# Late" })],
    ];
    for (const [type, body] of bodies) {
      const res = await sends("/issues/HAR-1/comments", body, { ...SCRIPT, "content-type": type });
      expect(((await res.json()) as any).error).toBe(
        `${MOVED} saved. What you wrote is still here: copy it, open the new address, and put it in there.`,
      );
    }
    const ja = await sends("/issues/HAR-1", { body: "潮" }, { ...SCRIPT, "accept-language": "ja" });
    expect(((await ja.json()) as any).error).toContain("このサイトは localhost:8787 に移ったため、保存していません。");
  });

  it("gets a page with its words to copy, where a form has left it", async () => {
    const from = { ...VISIT, referer: `${BEFORE}/a/${tides}?comments=1` };
    const res = await sends(
      `/a/${tides}/comments`,
      { csrf: "secret-token", title: 'A "boat"', body: "<b>Late</b>\nagain", body_was: "no" },
      from,
    );
    expect(res.status).toBe(410);
    const html = await res.text();
    expect(wordsOf(html)).toContain("This site has moved");
    expect(wordsOf(html)).toContain("What you sent was not saved.");
    expect(html).toMatch(/<textarea[^>]* readonly[^>]*>\n?A &quot;boat&quot;<\/textarea>/);
    expect(html).toMatch(/<textarea[^>]* readonly[^>]*>\n?&lt;b&gt;Late&lt;\/b&gt;\nagain<\/textarea>/);
    for (const other of ["secret-token", ">no<"]) expect(html).not.toContain(other);
    expect(html).toContain(`href="${ORIGIN}/a/${tides}?comments=1"`);
    // As strict as every page of ours.
    const ours = await SELF.fetch(`${ORIGIN}/auth/link/none`, { headers: VISIT });
    for (const name of [
      "x-frame-options",
      "referrer-policy",
      "permissions-policy",
      "cache-control",
      "x-content-type-options",
    ])
      expect([name, res.headers.get(name)]).toEqual([name, ours.headers.get(name)]);
    const policy = (one: Response) => one.headers.get("content-security-policy")?.replace(/'nonce-[^']+'/, "");
    expect(policy(res)).toBe(policy(ours));
  });

  it("gives back what people write in the short fields too, and a text that was sent without a script", async () => {
    const page = async (fields: Record<string, string>) => (await sends("/issues/HAR-1", fields, VISIT)).text();
    const link = await page({ link: "https://harbor.example/tide", link_title: "The table" });
    expect(link).toMatch(/>Address<\/label>.*>\n?https:\/\/harbor\.example\/tide<\/textarea>/s);
    expect(link).toMatch(/>Title of the link<\/label>.*>\n?The table<\/textarea>/s);
    expect(await page({ link_kind: "blocks", other: "HAR-7" })).toMatch(/>Issue<\/label>.*>\n?HAR-7<\/textarea>/s);
    for (const name of ["markdown", "source"])
      expect(await page({ [name]: "# Late" })).toMatch(/>Text<\/label>.*>\n?# Late<\/textarea>/s);
  });

  it("is not read any further than somebody could have written", async () => {
    let read = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(to) {
        read += 1;
        if (read > 64) to.close();
        else to.enqueue(new Uint8Array(1024 * 1024).fill(97));
      },
    });
    const headers = { ...VISIT, origin: BEFORE, "content-type": "application/x-www-form-urlencoded" };
    const more = { method: "POST", body: endless, duplex: "half" };
    const res = await ask(`/a/${tides}/comments`, headers, more as RequestInit);
    expect(res.status).toBe(410);
    expect(wordsOf(await res.text())).toContain("Nothing was changed.");
    expect(read).toBeLessThan(12);
  });

  it("repeats nothing that another site has sent, and says so where nothing was written", async () => {
    const foreign = await sends("/new", { title: "Buy now" }, { ...VISIT, origin: "https://evil.example" });
    const html = await foreign.text();
    expect(foreign.status).toBe(410);
    expect(html).not.toContain("Buy now");
    expect(wordsOf(html)).toContain("It is at localhost:8787 now. Nothing was changed.");
    // Its address says nothing of where on this site it was.
    expect(html).toContain(`href="${ORIGIN}/"`);
    for (const referer of ["https://evil.example/x", `${BEFORE}.evil.example/x`])
      expect(await (await sends("/new", {}, { ...VISIT, referer })).text()).toContain(`href="${ORIGIN}/"`);
  });

  it("says it in a frame too, with a way to the new address", async () => {
    for (const dest of ["iframe", "embed", "object"]) {
      const res = await ask(`/c/token/!artifact/pdf.html`, { ...VISIT, "sec-fetch-dest": dest });
      expect([dest, res.status]).toEqual([dest, 410]);
      const html = await res.text();
      expect(html).toContain("This site has moved to localhost:8787.");
      expect(html).toContain(`<a href="${ORIGIN}/c/token/!artifact/pdf.html" target="_blank" rel="noopener">`);
      expect(res.headers.get("content-security-policy")).toContain("frame-ancestors 'self'");
      expect(res.headers.get("x-frame-options")).toBeNull();
    }
  });

  it("begins and ends no session there", async () => {
    for (const [path, form] of [
      ["/auth/logout", { csrf: owner.csrf }],
      ["/auth/link/abc", {}],
      ["/invite/abc/options", {}],
      ["/account/passkeys/options", {}],
    ] as const) {
      const res = await sends(path, form, VISIT);
      expect([path, res.status, res.headers.getSetCookie()]).toEqual([path, 410, []]);
    }
    const still = await SELF.fetch(`${ORIGIN}/account`, { headers: { cookie: owner.cookie }, redirect: "manual" });
    expect(still.status).toBe(200);
  });
});
