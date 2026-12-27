import { describe, expect, it } from "@rolltop/testing";
import { moveToTrash, takeFromTrash } from "../src/pages/store.ts";
import {
  browserGet,
  browserPost,
  claimsOf,
  createDevice,
  frameSrcOf,
  ORIGIN,
  publicLinkOf,
  publish,
  ROOT,
  ranOut,
  sessionCookie,
  tokenOf,
  withoutNav,
} from "./support/helpers.ts";
import { wordsOf } from "./support/project.ts";
import { env, SELF } from "./support/runtime.ts";

async function publishPage(html = "<h1>hello public</h1>") {
  const device = await createDevice();
  const { body } = await publish(device, { "index.html": html, "data.json": '{"ok":true}' }, { title: "Shared page" });
  return { device, id: body.id as string };
}

/** Turns the public link on as the owner and returns its path. */
async function share(id: string, owner: { cookie: string; csrf: string }, path = ""): Promise<string> {
  const res = await browserPost(`/a/${id}/share${path}`, owner.cookie, { csrf: owner.csrf });
  expect(res.status).toBe(303);
  expect(res.headers.get("location")).toBe(`/a/${id}?share=1`);
  return publicLinkOf(id, owner);
}

describe("public links", () => {
  it("lets anyone with the link view the latest version without signing in", async () => {
    const owner = await sessionCookie(ROOT);
    const { id } = await publishPage();
    const path = await share(id, owner);
    expect(path).toMatch(new RegExp(`^/s/${id}/[A-Za-z0-9_-]{43}$`));

    const res = await browserGet(path);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
    const src = await frameSrcOf(res);
    const content = await browserGet(src);
    expect(content.status).toBe(200);
    expect(withoutNav(await content.text())).toBe("<h1>hello public</h1>");
    // Relative files resolve under the same token.
    expect(await (await browserGet(src.replace(/index\.html$/, "data.json"))).text()).toBe('{"ok":true}');

    const token = await browserGet(`${path}/token`);
    expect(token.status).toBe(200);
    expect(((await token.json()) as { src: string }).src).toMatch(/^\/c\//);
  });

  it("does not show the list, versions or the owner's controls on the public page", async () => {
    const owner = await sessionCookie(ROOT);
    const { id } = await publishPage();
    const res = await browserGet(await share(id, owner));
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('<div class="shared"><header><h1 dir="auto">Shared page</h1>');
    for (const owners of ["Versions", `/a/${id}`, "Turn off", 'name="csrf"']) expect(html).not.toContain(owners);
  });

  it("speaks the language of whoever opens it", async () => {
    const { id } = await publishPage();
    const res = await browserGet(await share(id, await sessionCookie(ROOT)), "", { "accept-language": "ja" });
    const html = await res.text();
    expect(html).toContain('<html lang="ja"');
    expect(html).toContain("<small>更新 <time ");
    expect(html).toContain("<span>新しいタブで開く</span></a>");
  });

  it("says to whoever has an old one that it ended, and what they can do", async () => {
    const owner = await sessionCookie(ROOT);
    const { id } = await publishPage();
    const path = await share(id, owner);
    await share(id, owner, "/reset");
    const read = async (lang: string) => {
      const res = await browserGet(path, "", { accept: "text/html", "accept-language": lang });
      return [res.status, wordsOf(await res.text())];
    };
    const { host } = new URL(ORIGIN);
    expect(await read("en")).toEqual([
      404,
      `Nothing here – ${host} ${host} Nothing here This link has expired or was turned off. Ask the person who sent it for a new one.`,
    ]);
    expect(await read("ja")).toEqual([
      404,
      `見つかりません – ${host} ${host} 見つかりません このリンクは、オフにされたか、期限が切れています。送ってくれた人に、新しいリンクを頼んでください。`,
    ]);
  });

  it("refuses a wrong key and a page without a link", async () => {
    const owner = await sessionCookie(ROOT);
    const { id } = await publishPage();
    expect((await browserGet(`/s/${id}/${"A".repeat(43)}`)).status).toBe(404);
    const path = await share(id, owner);
    // Not at its end, where one key in a thousand has these letters anyway.
    const other = path.replace(/[^/]+$/, (key) => (key[0] === "A" ? "B" : "A") + key.slice(1));
    expect((await browserGet(other)).status).toBe(404);
    expect((await browserGet(`${path}x`)).status).toBe(404);
    expect((await browserGet(`/s/${id}/not*a*key`)).status).toBe(404);
    expect((await browserPost(`/a/${"0".repeat(16)}/share`, owner.cookie, { csrf: owner.csrf })).status).toBe(404);
  });

  it("shows the newest version after a republish", async () => {
    const owner = await sessionCookie(ROOT);
    const { device, id } = await publishPage("<p>v1</p>");
    const path = await share(id, owner);
    await publish(device, { "index.html": "<p>v2</p>" }, { id, base_version: 1 } as never);
    const src = await frameSrcOf(await browserGet(path));
    expect(withoutNav(await (await browserGet(src)).text())).toBe("<p>v2</p>");
  });

  it("turning it off closes the page and the content it already handed out", async () => {
    const owner = await sessionCookie(ROOT);
    const { id } = await publishPage();
    const path = await share(id, owner);
    const src = await frameSrcOf(await browserGet(path));
    expect((await browserPost(`/a/${id}/share/off`, owner.cookie, { csrf: owner.csrf })).status).toBe(303);
    expect((await browserGet(path)).status).toBe(404);
    expect((await browserGet(`${path}/token`)).status).toBe(404);
    expect((await browserGet(src)).status).toBe(403);
    // The owner's own viewer is unaffected.
    expect((await browserGet(`/a/${id}`, owner.cookie)).status).toBe(200);
  });

  it("a new link replaces the old one; extending keeps the URL", async () => {
    const owner = await sessionCookie(ROOT);
    const { id } = await publishPage();
    const first = await share(id, owner);
    const extended = await share(id, owner);
    expect(extended).toBe(first);
    const second = await share(id, owner, "/reset");
    expect(second).not.toBe(first);
    expect((await browserGet(first)).status).toBe(404);
    expect((await browserGet(second)).status).toBe(200);
  });

  it("a new link ends the frames that were opened with the old one, and none has the preview of who writes", async () => {
    const owner = await sessionCookie(ROOT);
    const { id } = await publishPage();
    const old = await frameSrcOf(await browserGet(await share(id, owner)));
    expect((await browserGet(old)).status).toBe(200);
    const now = await frameSrcOf(await browserGet(await share(id, owner, "/reset")));
    expect([(await browserGet(old)).status, (await browserGet(now)).status]).toEqual([403, 200]);
    expect((await browserGet(now.replace(/index\.html$/, "!artifact/preview.html"))).status).toBe(404);
  });

  it("expires after 30 days", async () => {
    const owner = await sessionCookie(ROOT);
    const { id } = await publishPage();
    const path = await share(id, owner);
    const row = await env.DB.prepare("select share_expires_at from artifacts where id = ?")
      .bind(id)
      .first<{ share_expires_at: string }>();
    const days = (Date.parse(row!.share_expires_at) - Date.now()) / 864e5;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThanOrEqual(30);
    await env.DB.prepare("update artifacts set share_expires_at = ? where id = ?")
      .bind(new Date(Date.now() - 1000).toISOString(), id)
      .run();
    expect((await browserGet(path)).status).toBe(404);
    // Extending an expired link makes a new URL rather than reviving the old one.
    const again = await share(id, owner);
    expect(again).not.toBe(path);
  });

  it("deleting the page turns the link off, and restoring does not reopen it", async () => {
    const owner = await sessionCookie(ROOT);
    const { id } = await publishPage();
    const path = await share(id, owner);
    expect(await moveToTrash(env.DB, id)).toEqual({ above: null, under: [] });
    expect((await browserGet(path)).status).toBe(404);
    await takeFromTrash(env.DB, id);
    expect((await browserGet(path)).status).toBe(404);
  });

  it("only the owner, with a passkey session and a same-origin form, can change it", async () => {
    const owner = await sessionCookie(ROOT);
    const viewer = await sessionCookie("viewer");
    const { id } = await publishPage();
    expect((await browserPost(`/a/${id}/share`, viewer.cookie, { csrf: viewer.csrf })).status).toBe(403);
    expect((await browserPost(`/a/${id}/share`, owner.cookie, { csrf: owner.csrf }, "null")).status).toBe(403);
    expect((await browserPost(`/a/${id}/share`, owner.cookie, { csrf: "wrong" })).status).toBe(403);
    await env.DB.prepare("update sessions set session_kind = 'device' where user_id = ?").bind(owner.userId).run();
    expect((await browserPost(`/a/${id}/share`, owner.cookie, { csrf: owner.csrf })).status).toBe(302);
    const row = await env.DB.prepare("select share_nonce from artifacts where id = ?")
      .bind(id)
      .first<{ share_nonce: string | null }>();
    expect(row?.share_nonce).toBeNull();
    // Nobody else is offered it.
    expect(await (await browserGet(`/a/${id}?share=1`, viewer.cookie)).text()).not.toContain(`/a/${id}/share"`);
  });

  it("records turning links on and off without the key", async () => {
    const owner = await sessionCookie(ROOT);
    const { id } = await publishPage();
    const path = await share(id, owner);
    await browserPost(`/a/${id}/share/off`, owner.cookie, { csrf: owner.csrf });
    const { results } = await env.DB.prepare(
      "select action, metadata from audit_events where target_id = ? order by event_at",
    )
      .bind(id)
      .all<{ action: string; metadata: string | null }>();
    expect(results.map((r) => r.action)).toEqual(expect.arrayContaining(["share.enable", "share.disable"]));
    const key = path.split("/").pop()!;
    for (const r of results) expect(r.metadata ?? "").not.toContain(key);
  });

  it("marks shared pages in the list", async () => {
    const owner = await sessionCookie(ROOT);
    const { id } = await publishPage();
    await share(id, owner);
    const list = await (await browserGet("/pages", owner.cookie)).text();
    expect(list.split(`href="/a/${id}"`)[1]!.split("</a>")[0]).toContain("Public link");
  });

  it("keeps the frame's URL while the public page renews its lease, and still closes it when the link is turned off", async () => {
    const owner = await sessionCookie(ROOT);
    const { id } = await publishPage();
    const path = await share(id, owner);
    const src = await frameSrcOf(await browserGet(path));
    expect(claimsOf(src)).toHaveProperty("l");
    const late = await ranOut(src);
    expect((await browserGet(late)).status).toBe(403);
    const ask = (body: string, at = path) =>
      SELF.fetch(`${ORIGIN}${at}/lease`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      });
    const renew = (token: string, at = path) => ask(JSON.stringify({ token }), at);
    for (const body of ["", "null", "{}"]) {
      const res = await ask(body);
      expect([res.status, await res.json()]).toEqual([400, { error: "That is not the lease of this page." }]);
    }
    expect((await renew(tokenOf(late))).status).toBe(200);
    expect(withoutNav(await (await browserGet(late)).text())).toBe("<h1>hello public</h1>");
    // Another page's public link does not renew it.
    const other = await publishPage();
    expect((await renew(tokenOf(late), await share(other.id, owner))).status).toBe(400);

    expect((await browserPost(`/a/${id}/share/off`, owner.cookie, { csrf: owner.csrf })).status).toBe(303);
    expect((await browserGet(late)).status).toBe(403);
    expect((await renew(tokenOf(late))).status).toBe(404);
  });

  it("opens a new tab through a link that makes a fresh URL", async () => {
    const owner = await sessionCookie(ROOT);
    const { id } = await publishPage();
    const path = await share(id, owner);
    expect(await (await browserGet(path)).text()).toContain(`<a class="tool text" href="${path}/open" target="_blank"`);
    const res = await browserGet(`${path}/open`);
    expect(res.status).toBe(302);
    const src = res.headers.get("location")!;
    expect(claimsOf(src)).not.toHaveProperty("l");
    expect(withoutNav(await (await browserGet(src)).text())).toBe("<h1>hello public</h1>");
  });
});
