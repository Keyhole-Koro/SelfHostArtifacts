import { describe, expect, it } from "@rolltop/testing";
import { sign } from "../src/core/signed.ts";
import { CONTENT_TOKEN_SECONDS, mintContentToken } from "../src/render/content.ts";
import {
  browserGet,
  claimsOf,
  contentSrc,
  createDevice,
  frameSrcOf,
  ORIGIN,
  publish,
  ROOT,
  ranOut,
  sessionCookie,
  signedFetch,
  tokenOf,
  withoutNav,
} from "./support/helpers.ts";
import { partOf, wordsOf } from "./support/project.ts";
import { env, SELF } from "./support/runtime.ts";

const SECRET = "test-content-secret";

async function published(
  files: Record<string, string> = { "index.html": "<h1>hi</h1>", "css/site.css": "h1{}" },
  extra = {},
) {
  const device = await createDevice();
  const { body } = await publish(device, files, extra);
  const { cookie } = await sessionCookie(ROOT);
  return { id: body.id as string, cookie, device };
}

describe("the content of a page", () => {
  it("keeps bearer content URLs short-lived", async () => {
    const before = Math.floor(Date.now() / 1000);
    const { exp } = await mintContentToken(SECRET, { page: "artifact", version: 1 });
    expect(exp).toBeGreaterThanOrEqual(before + CONTENT_TOKEN_SECONDS);
    expect(exp).toBeLessThanOrEqual(before + CONTENT_TOKEN_SECONDS + 1);
    expect(CONTENT_TOKEN_SECONDS).toBe(10 * 60);
  });

  it("serves the entry and relative files under the token", async () => {
    const { id, cookie } = await published();
    const src = await contentSrc(id, cookie);
    const page = await SELF.fetch(`${ORIGIN}${src}`);
    expect(page.status).toBe(200);
    // In the viewer our script follows the page's own bytes (render/nav.ts).
    expect(withoutNav(await page.text())).toBe("<h1>hi</h1>");
    const css = await SELF.fetch(new URL("css/site.css", `${ORIGIN}${src}`));
    expect(css.headers.get("content-type")).toBe("text/css; charset=utf-8");
  });

  it("runs every response in an opaque-origin sandbox", async () => {
    const { id, cookie } = await published();
    const res = await SELF.fetch(`${ORIGIN}${await contentSrc(id, cookie)}`);
    const csp = res.headers.get("content-security-policy")!;
    expect(csp).toMatch(
      /^sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals;/,
    );
    expect(csp).not.toContain("allow-same-origin");
    expect(csp).toContain(`connect-src 'self' ${ORIGIN};`);
    // The site by name wherever it may be: Safari's engine does not take it for 'self' in a sandbox.
    expect(csp.replaceAll(`'self' ${ORIGIN}`, "")).not.toContain("'self'");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("strict-transport-security")).toBe("max-age=31536000; includeSubDomains");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("adds allowed hosts to connect-src", async () => {
    const { id, cookie } = await published({ "index.html": "x" }, { allow_connect: ["api.example.com"] });
    const res = await SELF.fetch(`${ORIGIN}${await contentSrc(id, cookie)}`);
    expect(res.headers.get("content-security-policy")).toContain(
      `connect-src 'self' ${ORIGIN} https://api.example.com;`,
    );
  });

  it("does not need the session cookie, and does not accept it in place of a token", async () => {
    const { id, cookie } = await published();
    const src = await contentSrc(id, cookie);
    expect((await SELF.fetch(`${ORIGIN}${src}`)).status).toBe(200);
    expect((await SELF.fetch(`${ORIGIN}/c/not-a-token/index.html`, { headers: { cookie } })).status).toBe(403);
  });

  it("refuses an expired or forged token", async () => {
    const { id } = await published();
    const expired = await sign({ a: id, v: 1, exp: Math.floor(Date.now() / 1000) - 1 }, SECRET);
    expect((await SELF.fetch(`${ORIGIN}/c/${expired}/index.html`)).status).toBe(403);
    const forged = await sign({ a: id, v: 1, exp: Math.floor(Date.now() / 1000) + 60 }, "wrong secret");
    expect((await SELF.fetch(`${ORIGIN}/c/${forged}/index.html`)).status).toBe(403);
  });

  it("says in the reader's words why there is nothing to see, on a page as sandboxed as any other", async () => {
    const { id, cookie, device } = await published();
    const open = await contentSrc(id, cookie);
    const late = await ranOut(open);
    const read = async (src: string, dest: string, lang = "en") => {
      const res = await SELF.fetch(ORIGIN + src, { headers: { "sec-fetch-dest": dest, "accept-language": lang } });
      expect(res.headers.get("content-security-policy")).toMatch(/^sandbox allow-scripts .*frame-ancestors 'self'/);
      const html = await res.text();
      return { status: res.status, type: res.headers.get("content-type"), html, says: wordsOf(partOf(html, "<body")) };
    };
    // The screen around a frame opens the page again.
    const framed = await read(late, "iframe");
    expect(framed).toMatchObject({ status: 403, type: "text/html; charset=utf-8" });
    expect(framed.html).toContain('parent.postMessage({ type: "artifact:ran-out" }, "*")');
    expect(framed.html).not.toContain(`/a/${id}`);
    // In a tab of its own nothing does, so there is a way back.
    const alone = await read(late, "document", "ja");
    expect(alone.html).toContain('<html lang="ja">');
    expect(alone.says).toBe("このアドレスで開けるのは10分間だけです。 ページを開き直す");
    expect(alone.html).toContain(`<a href="/a/${id}">ページを開き直す</a>`);
    expect(alone.html).not.toContain("<script>");
    const other = await read(new URL("oars.html", ORIGIN + open).pathname, "iframe");
    expect(other).toMatchObject({ status: 404, says: "This page has no file oars.html." });
    // What a script of the page asks for is no page.
    expect(await read(late, "empty")).toMatchObject({ status: 403, type: "text/plain; charset=utf-8" });
    await signedFetch(device, "DELETE", `/api/v1/artifacts/${id}`);
    expect(await read(open, "document")).toMatchObject({ status: 404, says: "This page was deleted." });
  });

  it("serves only the files of the token's version", async () => {
    const { id, cookie, device } = await published({ "index.html": "v1", "old.txt": "old" });
    await publish(device, { "index.html": "v2" }, { id, base_version: 1 });
    const v1 = await contentSrc(id, cookie, 1);
    expect(withoutNav(await (await SELF.fetch(`${ORIGIN}${v1}`)).text())).toBe("v1");
    const v2 = await contentSrc(id, cookie);
    expect(withoutNav(await (await SELF.fetch(`${ORIGIN}${v2}`)).text())).toBe("v2");
    expect((await SELF.fetch(new URL("old.txt", `${ORIGIN}${v2}`))).status).toBe(404);
  });

  it("does not resolve paths outside of the page", async () => {
    const { id } = await published();
    const { token } = await mintContentToken(SECRET, { page: id, version: 1 });
    expect((await SELF.fetch(`${ORIGIN}/c/${token}/..%2F..%2Fapi%2Fv1%2Fartifacts`)).status).toBe(404);
    expect((await SELF.fetch(`${ORIGIN}/c/${token}/constructor`)).status).toBe(404); // every object's, no file
  });

  it("stops serving a deleted page", async () => {
    const { id, cookie, device } = await published();
    const src = await contentSrc(id, cookie);
    await signedFetch(device, "DELETE", `/api/v1/artifacts/${id}`);
    expect((await SELF.fetch(`${ORIGIN}${src}`)).status).toBe(404);
  });
});

describe("the screen of a page", () => {
  it("frames the content without allow-same-origin", async () => {
    const { id, cookie } = await published();
    const res = await browserGet(`/a/${id}`, cookie);
    const html = await res.text();
    const flags = "allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals";
    // Its script makes the frame, which is there without scripts too.
    expect(html).toMatch(/<div class="stage"[^>]* data-src="\/c\/[^"]+\/index.html"/);
    expect(html).toContain(` data-sandbox="${flags}"`);
    expect(html).toMatch(
      new RegExp(`<noscript><iframe src="/c/[^"]+/index.html" sandbox="${flags}" title="Test page"></iframe>`),
    );
    expect(html).not.toContain("allow-same-origin");
    expect(res.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  });

  it("opens a new tab through a link that makes a fresh URL of the shown version, without a lease", async () => {
    const { id, cookie, device } = await published({ "index.html": "v1" });
    await publish(device, { "index.html": "v2" }, { id, base_version: 1 });
    const html = await (await browserGet(`/a/${id}/v/1?about=1`, cookie)).text();
    expect(html).toContain(`href="/a/${id}/open?v=1" target="_blank"`);
    const res = await browserGet(`/a/${id}/open?v=1`, cookie);
    expect(res.status).toBe(302);
    const src = res.headers.get("location")!;
    expect(claimsOf(src)).toMatchObject({ a: id, v: 1 });
    expect(claimsOf(src)).not.toHaveProperty("l");
    expect(withoutNav(await (await SELF.fetch(`${ORIGIN}${src}`)).text())).toBe("v1");
    // Copying the link gives no one the page: without a session it goes to sign-in.
    expect((await browserGet(`/a/${id}/open?v=1`)).headers.get("location")).toMatch(/^\/auth\/login\?next=/);
  });
});

/** Asks for another ten minutes of a frame URL's lease, as the script of a page's screen does. */
function renew(id: string, who: { cookie: string; csrf: string }, token: string, headers: Record<string, string> = {}) {
  return SELF.fetch(`${ORIGIN}/a/${id}/lease`, {
    method: "POST",
    headers: { cookie: who.cookie, origin: ORIGIN, "x-csrf": who.csrf, "content-type": "application/json", ...headers },
    body: JSON.stringify({ token }),
    redirect: "manual",
  });
}

describe("frame leases", () => {
  it("keeps the frame's URL serving past its ten minutes while the screen renews the lease", async () => {
    const { id } = await published();
    const owner = await sessionCookie(ROOT);
    const src = await frameSrcOf(await browserGet(`/a/${id}`, owner.cookie));
    expect(claimsOf(src)).toMatchObject({ a: id, v: 1, u: owner.userId, l: expect.stringMatching(/^[0-9a-z]{16}$/) });
    // Ten minutes later, without a renewal, it has run out like any other token.
    const late = await ranOut(src);
    expect((await SELF.fetch(`${ORIGIN}${late}`)).status).toBe(403);

    const before = Math.floor(Date.now() / 1000);
    const res = await renew(id, owner, tokenOf(late));
    expect(res.status).toBe(200);
    const { exp } = (await res.json()) as { exp: number };
    expect(exp).toBeGreaterThanOrEqual(before + CONTENT_TOKEN_SECONDS);
    expect(exp).toBeLessThanOrEqual(before + CONTENT_TOKEN_SECONDS + 1);
    // The same URL serves the page and the files beside it again: the frame never needs a new one.
    expect(withoutNav(await (await SELF.fetch(`${ORIGIN}${late}`)).text())).toBe("<h1>hi</h1>");
    expect((await SELF.fetch(new URL("css/site.css", `${ORIGIN}${late}`))).status).toBe(200);

    // A lease that was not renewed in time has ended.
    await env.DB.prepare("update content_leases set expires_at = ? where id = ?")
      .bind(new Date(Date.now() - 1000).toISOString(), claimsOf(src).l)
      .run();
    expect((await SELF.fetch(`${ORIGIN}${late}`)).status).toBe(403);
  });

  it("is renewed only by the person the URL was made for, for that page, from the site", async () => {
    const { id, device } = await published();
    const other = await published();
    const owner = await sessionCookie(ROOT);
    const token = tokenOf(await frameSrcOf(await browserGet(`/a/${id}`, owner.cookie)));
    expect((await renew(other.id, owner, token)).status).toBe(400);
    expect((await renew(id, await sessionCookie(ROOT), token)).status).toBe(400);
    expect((await renew(id, owner, tokenOf(await contentSrc(id, owner.cookie)))).status).toBe(400); // no lease
    expect((await renew(id, owner, "not-a-token")).status).toBe(400);
    expect((await renew(id, owner, token, { "x-csrf": "wrong" })).status).toBe(403);
    expect((await renew(id, owner, token, { origin: "null" })).status).toBe(403); // from a sandboxed page
    expect((await renew(id, owner, token)).status).toBe(200);
    // Once the page is gone the lease is not renewed, and the URL stops within ten minutes.
    await signedFetch(device, "DELETE", `/api/v1/artifacts/${id}`);
    expect((await renew(id, owner, token)).status).toBe(404);
  });

  it("refuses what holds no token at all in the same words", async () => {
    const { id } = await published();
    const { cookie, csrf } = await sessionCookie(ROOT);
    for (const body of ["null", "{}", "7", "no JSON"]) {
      const headers = { cookie, origin: ORIGIN, "x-csrf": csrf, "content-type": "application/json" };
      const res = await SELF.fetch(`${ORIGIN}/a/${id}/lease`, { method: "POST", headers, body });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "That is not the lease of this page." });
    }
  });

  it("does not let a token without a lease serve past its expiry", async () => {
    const { id, cookie } = await published();
    const owner = await sessionCookie(ROOT);
    const late = await ranOut(await contentSrc(id, cookie));
    expect((await renew(id, owner, tokenOf(late))).status).toBe(400);
    expect((await SELF.fetch(`${ORIGIN}${late}`)).status).toBe(403);
  });
});
