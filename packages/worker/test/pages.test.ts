import { describe, expect, it } from "@artifact/testing";
import { base64url } from "../src/core/encoding.ts";
import { app } from "../src/index.ts";
import {
  browserGet,
  browserPost,
  createDevice,
  ORIGIN,
  publish,
  ROOT,
  sessionCookie,
  signedFetch,
  signedJson,
} from "./support/helpers.ts";
import { env, SELF } from "./support/runtime.ts";

describe("sign-in and roles", () => {
  it("sends anonymous visitors to sign in", async () => {
    const res = await browserGet("/settings");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/auth/login?next=%2Fsettings");
  });

  it("leads back from a form to the page that it stands on, and never to another site", async () => {
    const from = async (referer: string) => {
      const res = await SELF.fetch(`${ORIGIN}/issues/HAR-1/comments`, {
        method: "POST",
        headers: { origin: ORIGIN, referer },
        redirect: "manual",
      });
      return res.headers.get("location");
    };
    expect(await from(`${ORIGIN}/p/Harbor?open=HAR-1`)).toBe("/auth/login?next=%2Fp%2FHarbor%3Fopen%3DHAR-1");
    expect(await from("https://evil.example/p/Harbor")).toBe("/auth/login?next=%2F");
  });

  it("dev login (DEV_LOGIN) signs in as the owner with a strict session cookie", async () => {
    const res = await browserGet("/auth/login?next=/settings");
    expect(res.headers.get("location")).toBe("/settings");
    const cookie = res.headers.get("set-cookie")!;
    expect(cookie).toMatch(/^__Host-artifact_session=/);
    expect(cookie).toContain("SameSite=Strict");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
  });

  it("does not follow a next parameter off the site", async () => {
    const res = await browserGet("/auth/login?next=//evil.example");
    expect(res.headers.get("location")).toBe("/");
  });

  it("does not follow a next parameter made external by URL control-character normalization", async () => {
    const res = await browserGet("/auth/login?next=%2F%09%2Fevil.example");
    expect(res.headers.get("location")).toBe("/");
  });

  it("sets baseline browser security headers", async () => {
    const res = await browserGet("/auth/login");
    expect(res.headers.get("strict-transport-security")).toBe("max-age=31536000; includeSubDomains");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("permissions-policy")).toContain("camera=()");
  });

  it("lets a viewer read but not open settings", async () => {
    const { cookie } = await sessionCookie("viewer");
    expect((await browserGet("/", cookie)).status).toBe(200);
    expect((await browserGet("/account", cookie)).status).toBe(200);
    expect((await browserGet("/settings", cookie)).status).toBe(403);
  });

  it("finds nothing at an address that does not exist, whoever is signed in", async () => {
    const viewer = await sessionCookie("viewer"),
      owner = await sessionCookie(ROOT);
    for (const path of [
      "/no-such-page",
      "/a",
      "/settings/none",
      "/account/none",
      "/s/none",
      "/issues/a/b/c",
      "/assets/none.js",
    ]) {
      expect((await browserGet(path, viewer.cookie)).status, path).toBe(404);
      expect((await browserGet(path, owner.cookie)).status, path).toBe(404);
      expect((await browserGet(path)).headers.get("location"), path).toMatch(/^\/auth\/login\?next=/);
    }
    const api = await signedFetch(await createDevice(), "GET", "/api/v1/none", {});
    expect([api.status, ((await api.json()) as { error: { code: string } }).error.code]).toEqual([404, "not_found"]);
    expect((await SELF.fetch(`${ORIGIN}/api/v1/none`)).status).toBe(401);
  });

  it("keeps every address of the account for a full session, and of the settings for the owner", async () => {
    const viewer = await sessionCookie("viewer"),
      owner = await sessionCookie(ROOT);
    await env.DB.prepare(
      "insert into sessions (id, user_id, csrf, expires_at, session_kind) values ('paired', ?, 'csrf', ?, 'device')",
    )
      .bind(owner.userId, new Date(Date.now() + 60_000).toISOString())
      .run();
    const routes = new Set(
      app.routes
        .filter((r) => r.method !== "ALL" && /^\/(account|settings|pair)\b/.test(r.path))
        .map((r) => `${r.method} ${r.path}`),
    );
    expect(routes.size).toBeGreaterThan(15);
    await Promise.all(
      [...routes].map(async (route) => {
        const [method, path] = route.split(" ") as [string, string];
        const ask = (cookie: string) =>
          SELF.fetch(ORIGIN + path.replace(/:\w+/g, "x"), { method, headers: { cookie }, redirect: "manual" });
        const [none, paired, full] = await Promise.all([
          ask(""),
          ask("__Host-artifact_session=paired"),
          ask(viewer.cookie),
        ]);
        for (const res of [none, paired]) expect(res.headers.get("location"), route).toMatch(/^\/auth\/login\?next=/);
        if (path.startsWith("/account"))
          expect([200, 403], route).toContain(full.status); // 403: a form without an origin
        else expect([full.status, await full.text()], route).toEqual([403, "Only the owner can open this page."]);
      }),
    );
  });

  it("treats sessions inserted by old code during migration as view-only", async () => {
    const root = await sessionCookie(ROOT);
    await env.DB.prepare(
      "insert into sessions (id, user_id, csrf, expires_at) values ('rolling-session', ?, 'csrf', ?)",
    )
      .bind(root.userId, new Date(Date.now() + 60_000).toISOString())
      .run();
    const cookie = "__Host-artifact_session=rolling-session";
    expect((await browserGet("/", cookie)).status).toBe(200);
    expect((await browserGet("/settings", cookie)).status).toBe(302);
  });

  it("drops a session whose user was removed", async () => {
    const viewer = await sessionCookie("viewer");
    await env.DB.prepare("delete from users where id = ?").bind(viewer.userId).run();
    expect((await browserGet("/", viewer.cookie)).status).toBe(302);
  });

  it("ends a session after its time, and when somebody signs out, also for whoever kept its cookie", async () => {
    const [late, gone] = [await sessionCookie("viewer"), await sessionCookie("viewer")];
    expect((await browserGet("/", late.cookie)).status).toBe(200);
    await env.DB.prepare("update sessions set expires_at = ? where user_id = ?")
      .bind(new Date(Date.now() - 1000).toISOString(), late.userId)
      .run();
    expect((await browserGet("/", late.cookie)).headers.get("location")).toMatch(/^\/auth\/login/);

    expect((await browserPost("/auth/logout", gone.cookie, { csrf: gone.csrf })).status).toBe(200);
    expect((await browserGet("/", gone.cookie)).headers.get("location")).toMatch(/^\/auth\/login/);
  });

  it("refuses requests for another host", async () => {
    const res = await SELF.fetch("http://evil.example/", { redirect: "manual" });
    expect(res.status).toBe(421);
  });
});

describe("settings", () => {
  it("removing a person ends their sessions", async () => {
    const root = await sessionCookie(ROOT);
    const friend = await sessionCookie("viewer");
    const device = await createDevice("friend-laptop");
    await env.DB.prepare("update devices set user_id = ? where id = ?").bind(friend.userId, device.id).run();
    expect((await browserGet("/", friend.cookie)).status).toBe(200);
    const res = await browserPost(`/settings/users/${friend.userId}/remove`, root.cookie, { csrf: root.csrf });
    expect(res.status).toBe(303);
    expect((await browserGet("/", friend.cookie)).status).toBe(302);
    const sessions = await env.DB.prepare("select count(*) as n from sessions where user_id = ?")
      .bind(friend.userId)
      .first<{ n: number }>();
    expect(sessions?.n).toBe(0);
    const revoked = await env.DB.prepare("select revoked_at, user_id from devices where id = ?")
      .bind(device.id)
      .first<{ revoked_at: string | null; user_id: string | null }>();
    expect(revoked?.revoked_at).toBeTruthy();
    expect(revoked?.user_id).toBeNull();
    expect((await signedJson(device, "POST", "/api/v1/login-links", {})).status).toBe(401);
    const audit = await env.DB.prepare(
      "select actor_id, target_id from audit_events where action = 'user.remove' order by event_at desc limit 1",
    ).first<{ actor_id: string; target_id: string }>();
    expect(audit).toEqual({ actor_id: root.userId, target_id: friend.userId });
  });

  it("shows recent audit events without storing invite secrets", async () => {
    const root = await sessionCookie(ROOT);
    const invitePage = await (await browserPost("/settings/invites", root.cookie, { csrf: root.csrf })).text();
    const token = /\/invite\/([A-Za-z0-9_-]+)/.exec(invitePage)![1]!;
    const row = await env.DB.prepare(
      "select action, actor_id, metadata from audit_events where action = 'invite.create' order by event_at desc limit 1",
    ).first<{ action: string; actor_id: string; metadata: string }>();
    expect(row?.actor_id).toBe(root.userId);
    expect(row?.metadata).not.toContain(token);
    const settings = await (await browserGet("/settings", root.cookie)).text();
    expect(settings).toContain("Recent security activity");
    expect(settings).toContain("invite.create");
    expect(settings).not.toContain(token);
  });

  it("lets a user sign out every other browser session", async () => {
    const current = await sessionCookie("viewer");
    const other = await sessionCookie({ userId: current.userId });
    const res = await browserPost("/account/sessions/revoke-others", current.cookie, { csrf: current.csrf });
    expect(res.status).toBe(303);
    expect((await browserGet("/account", current.cookie)).status).toBe(200);
    expect((await browserGet("/account", other.cookie)).status).toBe(302);
  });

  it("lets anyone change their own name", async () => {
    const viewer = await sessionCookie("viewer");
    const res = await browserPost("/account/name", viewer.cookie, { csrf: viewer.csrf, name: "  Aiko   Tanaka " });
    expect(res.status).toBe(303);
    const row = await env.DB.prepare("select name from users where id = ?")
      .bind(viewer.userId)
      .first<{ name: string }>();
    expect(row?.name).toBe("Aiko Tanaka");
    expect(await (await browserGet("/account", viewer.cookie)).text()).toContain("Aiko Tanaka");
    expect((await browserPost("/account/name", viewer.cookie, { csrf: viewer.csrf, name: "   " })).status).toBe(400);
    expect((await browserPost("/account/name", viewer.cookie, { csrf: "wrong", name: "x" })).status).toBe(403);
  });

  it("does not let the owner remove themselves", async () => {
    const root = await sessionCookie(ROOT);
    expect((await browserPost(`/settings/users/${root.userId}/remove`, root.cookie, { csrf: root.csrf })).status).toBe(
      400,
    );
  });

  it("refuses a form from a sandboxed page (Origin: null)", async () => {
    const root = await sessionCookie(ROOT);
    const res = await browserPost("/settings/invites", root.cookie, { csrf: root.csrf }, "null");
    expect(res.status).toBe(403);
  });

  it("refuses a form without the CSRF token", async () => {
    const root = await sessionCookie(ROOT);
    const res = await browserPost("/settings/invites", root.cookie, { csrf: "wrong" });
    expect(res.status).toBe(403);
  });

  it("removes external access and restores from the trash", async () => {
    const device = await createDevice();
    const { body } = await publish(device, { "index.html": "x" }, { allow_connect: ["api.example.com"] });
    const root = await sessionCookie(ROOT);
    expect(await (await browserGet("/settings", root.cookie)).text()).toContain("api.example.com");
    await browserPost(`/settings/connect/${body.id}/revoke`, root.cookie, { csrf: root.csrf });
    const v = await env.DB.prepare("select allow_connect from versions where artifact_id = ?")
      .bind(body.id)
      .first<{ allow_connect: string | null }>();
    expect(v?.allow_connect).toBeNull();

    await env.DB.prepare("update artifacts set deleted_at = ? where id = ?")
      .bind(new Date().toISOString(), body.id)
      .run();
    await browserPost(`/settings/trash/${body.id}/restore`, root.cookie, { csrf: root.csrf });
    expect((await browserGet(`/a/${body.id}`, root.cookie)).status).toBe(200);
  });
});

describe("device pairing", () => {
  async function startPairing(address = "unknown") {
    const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const raw = new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
    const res = await SELF.fetch(`${ORIGIN}/api/v1/devices/pair`, {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": address },
      body: JSON.stringify({ name: "codex-laptop", public_key: base64url(raw) }),
    });
    expect(res.status).toBe(201);
    return (await res.json()) as { code: string; approve_url: string };
  }

  async function poll(code: string) {
    return (await (await SELF.fetch(`${ORIGIN}/api/v1/devices/pair/${code}`)).json()) as {
      status: string;
      device_id?: string;
    };
  }

  it("registers the key once root approves", async () => {
    const { code, approve_url } = await startPairing();
    expect(approve_url).toBe(`${ORIGIN}/pair/${code}`);
    expect((await poll(code)).status).toBe("pending");

    const root = await sessionCookie(ROOT);
    const page = await (await browserGet(`/pair/${code}`, root.cookie)).text();
    expect(page).toContain(code);
    expect(page).toContain("codex-laptop");

    await browserPost(`/pair/${code}`, root.cookie, { csrf: root.csrf, decision: "approve" });
    const result = await poll(code);
    expect(result.status).toBe("approved");
    const device = await env.DB.prepare("select name from devices where id = ?")
      .bind(result.device_id!)
      .first<{ name: string }>();
    expect(device?.name).toBe("codex-laptop");
  });

  it("creates only one device when approval requests race", async () => {
    const { code } = await startPairing();
    const root = await sessionCookie(ROOT);
    await Promise.all([
      browserPost(`/pair/${code}`, root.cookie, { csrf: root.csrf, decision: "approve" }),
      browserPost(`/pair/${code}`, root.cookie, { csrf: root.csrf, decision: "approve" }),
    ]);
    const pairing = await env.DB.prepare("select device_id from pairings where code = ?")
      .bind(code)
      .first<{ device_id: string }>();
    const devices = await env.DB.prepare(
      "select count(*) as n from devices where public_key = (select public_key from pairings where code = ?)",
    )
      .bind(code)
      .first<{ n: number }>();
    expect(pairing?.device_id).toBeTruthy();
    expect(devices?.n).toBe(1);
  });

  it("takes one of two decisions at once, and tells the other how the request stands", async () => {
    const { code } = await startPairing("203.0.113.6"); // The other tests have used up what one address may ask for.
    const root = await sessionCookie(ROOT);
    const decide = (decision: string) => browserPost(`/pair/${code}`, root.cookie, { csrf: root.csrf, decision });
    const answers = await Promise.all([decide("approve"), decide("deny")]);
    expect(answers.map((res) => res.status).sort()).toEqual([200, 303]);
    expect(answers.find((res) => res.status === 303)!.headers.get("location")).toBe(`/pair/${code}`);
    const { results } = await env.DB.prepare("select action from audit_events where actor_id = ?")
      .bind(root.userId)
      .all();
    expect(results).toEqual([{ action: (await poll(code)).status === "approved" ? "device.approve" : "device.deny" }]);
  });

  it("does not let a viewer approve", async () => {
    const { code } = await startPairing();
    const viewer = await sessionCookie("viewer");
    const res = await browserPost(`/pair/${code}`, viewer.cookie, { csrf: viewer.csrf, decision: "approve" });
    expect(res.status).toBe(403);
    expect((await poll(code)).status).toBe("pending");
  });

  it("reports a denied request", async () => {
    const { code } = await startPairing();
    const root = await sessionCookie(ROOT);
    await browserPost(`/pair/${code}`, root.cookie, { csrf: root.csrf, decision: "deny" });
    expect((await poll(code)).status).toBe("denied");
    expect(await (await browserGet(`/pair/${code}`, root.cookie)).text()).toContain("This request was denied");
  });

  it("says the device was approved when the approval page is reloaded", async () => {
    const { code } = await startPairing();
    const root = await sessionCookie(ROOT);
    await browserPost(`/pair/${code}`, root.cookie, { csrf: root.csrf, decision: "approve" });
    const reload = await browserGet(`/pair/${code}`, root.cookie);
    expect(reload.status).toBe(200);
    const html = await reload.text();
    expect(html).toContain("codex-laptop can publish");
    expect(html).not.toContain("Approve</button>");
  });

  it("says an unknown code has expired", async () => {
    const root = await sessionCookie(ROOT);
    const res = await browserGet("/pair/ZZZZ-ZZZZ", root.cookie);
    expect(res.status).toBe(404);
    expect(await res.text()).toContain("expired");
  });

  it("lets three requests from one address wait for approval, also when they come at once", async () => {
    const ask = () =>
      SELF.fetch(`${ORIGIN}/api/v1/devices/pair`, {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.5" },
        body: JSON.stringify({ name: "x", public_key: "a".repeat(43) }),
      });
    // Not more than four: from the sixth on the rate limiter answers, in other words.
    const answers = await Promise.all([ask(), ask(), ask(), ask()]);
    expect(answers.map((res) => res.status).sort()).toEqual([201, 201, 201, 429]);
    const refused = answers.find((res) => res.status === 429)!;
    expect(await refused.text()).toContain("waiting for approval");
  });
});
