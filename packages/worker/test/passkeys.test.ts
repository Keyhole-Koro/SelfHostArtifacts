import { describe, expect, it } from "@artifact/testing";
import { createInvite } from "../src/accounts/invites.ts";
import { type SoftPasskey, softPasskey } from "./support/authenticator.ts";
import { browserGet, browserPost, createDevice, ORIGIN, sessionCookie, signedJson } from "./support/helpers.ts";
import { env, SELF } from "./support/runtime.ts";

/** Cookie header value from a response's Set-Cookie (name=value only). */
function cookieFrom(res: Response, name: string): string {
  const header = res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`));
  if (!header) throw new Error(`no ${name} cookie`);
  return header.split(";")[0]!;
}

async function post(path: string, body: string, headers: Record<string, string> = {}): Promise<Response> {
  return SELF.fetch(`${ORIGIN}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, ...headers },
    body,
  });
}

const postJson = (path: string, body: unknown, headers?: Record<string, string>): Promise<Response> =>
  post(path, JSON.stringify(body), headers);

/** Opens an invite as somebody new. What it returns sends the answer of their passkey. */
async function openInvite(token: string, name: string, key: SoftPasskey): Promise<() => Promise<Response>> {
  const optionsRes = await postJson(`/invite/${token}/options`, { name });
  expect(optionsRes.status).toBe(200);
  const response = await key.register(await optionsRes.json(), ORIGIN);
  const cookie = cookieFrom(optionsRes, "__Host-artifact_webauthn");
  return () => postJson(`/invite/${token}/verify`, { name, response }, { cookie });
}

/** Opens an invite and creates a user with a new passkey; returns the session cookie. */
async function acceptInvite(
  token: string,
  name: string,
  key: SoftPasskey,
): Promise<{ res: Response; session?: string }> {
  const res = await (await openInvite(token, name, key))();
  return { res, session: res.ok ? cookieFrom(res, "__Host-artifact_session") : undefined };
}

/** Asks the passkey to sign in. What it returns sends the answer. */
async function askPasskey(key: SoftPasskey): Promise<() => Promise<Response>> {
  const optionsRes = await postJson("/auth/passkey/login/options", {});
  const response = await key.authenticate(await optionsRes.json(), ORIGIN);
  const cookie = cookieFrom(optionsRes, "__Host-artifact_webauthn");
  return () => postJson("/auth/passkey/login/verify?next=/settings", { response }, { cookie });
}

const signInWith = async (key: SoftPasskey): Promise<Response> => (await askPasskey(key))();

describe("invites", () => {
  it("lets the owner create a viewer invite that works once", async () => {
    const root = await sessionCookie("root");
    const page = await (await browserPost("/settings/invites", root.cookie, { csrf: root.csrf })).text();
    const token = /\/invite\/([A-Za-z0-9_-]+)/.exec(page)![1]!;
    expect((await browserGet(`/invite/${token}`)).status).toBe(200);

    const { res, session } = await acceptInvite(token, "Aiko", await softPasskey());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ next: "/" });
    const user = await env.DB.prepare("select name, role from users where name = 'Aiko'").first();
    expect(user).toEqual({ name: "Aiko", role: "viewer" });
    expect((await browserGet("/", session)).status).toBe(200);
    expect((await browserGet("/settings/people", session)).status).toBe(403);

    expect((await browserGet(`/invite/${token}`)).status).toBe(404);
    const again = await postJson(`/invite/${token}/options`, { name: "Someone else" });
    expect(again.status).toBe(404);
  });

  it("ends an invite after its days", async () => {
    const path = `/invite/${await createInvite(env.DB, "viewer", null)}`;
    expect((await browserGet(path)).status).toBe(200);
    await env.DB.prepare("update invites set expires_at = ?")
      .bind(new Date(Date.now() - 1000).toISOString())
      .run();
    expect((await browserGet(path)).status).toBe(404);
  });

  it("makes one account with an invite, also when two answers come at once", async () => {
    const twoPeople = async (token: string) => [
      await openInvite(token, "Alex", await softPasskey()),
      await openInvite(token, "Robin", await softPasskey()),
    ];
    const oneTwice = async (token: string) => new Array(2).fill(await openInvite(token, "Kim", await softPasskey()));
    for (const open of [twoPeople, oneTwice]) {
      const token = await createInvite(env.DB, "viewer", null);
      const answers = await Promise.all((await open(token)).map((send) => send()));
      expect(answers.map((res) => res.ok).sort()).toEqual([false, true]);
      // The late one is told before the passkey is looked at (400), or when the account would be made (409).
      expect([400, 409]).toContain(answers.find((res) => !res.ok)!.status);
    }
    const { results } = await env.DB.prepare(
      "select p.user_id = u.id as own from users u left join passkeys p on p.user_id = u.id where u.name in ('Alex', 'Robin', 'Kim')",
    ).all();
    expect(results).toEqual([{ own: 1 }, { own: 1 }]);
  });

  it("makes an owner from an owner invite (the deploy script's link)", async () => {
    const token = await createInvite(env.DB, "root", null);
    const { session } = await acceptInvite(token, "Sam", await softPasskey());
    expect((await browserGet("/settings/people", session)).status).toBe(200);
  });

  it("refuses an answer to a different challenge", async () => {
    const token = await createInvite(env.DB, "viewer", null);
    const key = await softPasskey();
    const optionsRes = await postJson(`/invite/${token}/options`, { name: "Mallory" });
    const options = (await optionsRes.json()) as Record<string, unknown>;
    const forged = await key.register({ ...options, challenge: "AAAA" }, ORIGIN);
    const res = await postJson(
      `/invite/${token}/verify`,
      { name: "Mallory", response: forged },
      { cookie: cookieFrom(optionsRes, "__Host-artifact_webauthn") },
    );
    expect(res.status).toBe(400);
    expect(await env.DB.prepare("select 1 from users where name = 'Mallory'").first()).toBeNull();
  });

  it("refuses passkeys made for another site", async () => {
    const token = await createInvite(env.DB, "viewer", null);
    const key = await softPasskey();
    const optionsRes = await postJson(`/invite/${token}/options`, { name: "Eve" });
    const options = await optionsRes.json();
    const response = await key.register(options, "https://evil.example");
    const res = await postJson(
      `/invite/${token}/verify`,
      { name: "Eve", response },
      { cookie: cookieFrom(optionsRes, "__Host-artifact_webauthn") },
    );
    expect(res.status).toBe(400);
  });

  it("refuses requests from other origins", async () => {
    const token = await createInvite(env.DB, "viewer", null);
    const res = await postJson(`/invite/${token}/options`, { name: "x" }, { origin: "https://evil.example" });
    expect(res.status).toBe(403);
  });
});

describe("signing in with a passkey", () => {
  it("requires user verification for registration and authentication", async () => {
    const token = await createInvite(env.DB, "viewer", null);
    const optionsRes = await postJson(`/invite/${token}/options`, { name: "Verified" });
    const registrationOptions = (await optionsRes.json()) as any;
    expect(registrationOptions.authenticatorSelection.userVerification).toBe("required");

    const key = await softPasskey();
    const registered = await postJson(
      `/invite/${token}/verify`,
      { response: await key.register(registrationOptions, ORIGIN) },
      { cookie: cookieFrom(optionsRes, "__Host-artifact_webauthn") },
    );
    expect(registered.status).toBe(200);

    const loginOptionsRes = await postJson("/auth/passkey/login/options", {});
    const loginOptions = (await loginOptionsRes.json()) as any;
    expect(loginOptions.userVerification).toBe("required");
    const notVerified = await postJson(
      "/auth/passkey/login/verify",
      { response: await key.authenticate(loginOptions, ORIGIN, false) },
      { cookie: cookieFrom(loginOptionsRes, "__Host-artifact_webauthn") },
    );
    expect(notVerified.status).toBe(403);
  });

  it("signs in the user the passkey belongs to", async () => {
    const key = await softPasskey();
    await acceptInvite(await createInvite(env.DB, "root", null), "Sam", key);
    const res = await signInWith(key);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ next: "/settings" });
    expect((await browserGet("/settings", cookieFrom(res, "__Host-artifact_session"))).status).toBe(200);
    const row = await env.DB.prepare("select counter, last_used_at from passkeys where id = ?")
      .bind(key.id)
      .first<{ counter: number; last_used_at: string }>();
    expect(row?.counter).toBe(1);
    expect(row?.last_used_at).toBeTruthy();
  });

  it("takes an answer once, also of a passkey that does not count its uses", async () => {
    const key = await softPasskey();
    await acceptInvite(await createInvite(env.DB, "viewer", null), "Alex", key);
    const send = await askPasskey(key);
    expect((await send()).status).toBe(200);
    // One in a password manager says 0 each time.
    await env.DB.prepare("update passkeys set counter = 0 where id = ?").bind(key.id).run();
    const again = await send();
    expect(again.status).toBe(409);
    expect(again.headers.getSetCookie().filter((cookie) => cookie.includes("session"))).toEqual([]);
    expect((await signInWith(key)).status).toBe(200);
  });

  it("refuses what is not the answer of a passkey, as a mistake of whoever sent it", async () => {
    const invite = `/invite/${await createInvite(env.DB, "viewer", null)}`;
    for (const ceremony of ["/auth/passkey/login", invite]) {
      for (const body of ["{", "null", "{}", '{"response":null}', '{"response":{"id":5}}']) {
        const cookie = cookieFrom(await postJson(`${ceremony}/options`, { name: "Alex" }), "__Host-artifact_webauthn");
        expect([body, (await post(`${ceremony}/verify`, body, { cookie })).status]).toEqual([body, 400]);
      }
    }
    for (const body of ["{", "null", "{}", '{"name":5}', '{"name":" "}'])
      expect([body, (await post(`${invite}/options`, body)).status]).toEqual([body, 400]);
  });

  it("refuses a passkey that is not registered", async () => {
    expect((await signInWith(await softPasskey())).status).toBe(403);
  });

  it("refuses a passkey of a removed user", async () => {
    const key = await softPasskey();
    const { session } = await acceptInvite(await createInvite(env.DB, "viewer", null), "Gone", key);
    const user = await env.DB.prepare("select id from users where name = 'Gone'").first<{ id: string }>();
    const root = await sessionCookie("root");
    await browserPost(`/settings/users/${user!.id}/remove`, root.cookie, { csrf: root.csrf });
    expect((await signInWith(key)).status).toBe(403);
    expect((await browserGet("/", session)).status).toBe(302);
  });

  it("lets a signed-in user add a second passkey", async () => {
    const first = await softPasskey();
    const { session } = await acceptInvite(await createInvite(env.DB, "viewer", null), "Two Keys", first);
    const csrf = /<meta name="csrf" content="([^"]+)"/.exec(await (await browserGet("/account", session)).text())![1]!;
    const optionsRes = await postJson("/account/passkeys/options", {}, { cookie: session!, "x-csrf": csrf });
    expect(optionsRes.status).toBe(200);
    const second = await softPasskey();
    const response = await second.register(await optionsRes.json(), ORIGIN);
    const cookie = `${session}; ${cookieFrom(optionsRes, "__Host-artifact_webauthn")}`;
    const send = () => postJson("/account/passkeys/verify", { response }, { cookie, "x-csrf": csrf });
    expect((await send()).status).toBe(200);
    expect((await signInWith(second)).status).toBe(200);
    expect((await send()).status).toBe(409);
  });

  it("makes no account with a passkey that is somebody's already, and the invite still works", async () => {
    const key = await softPasskey();
    await acceptInvite(await createInvite(env.DB, "viewer", null), "Alex", key);
    const token = await createInvite(env.DB, "viewer", null);
    expect((await acceptInvite(token, "Noa", key)).res.status).toBe(409);
    expect((await acceptInvite(token, "Sam", await softPasskey())).res.status).toBe(200);
    expect(await env.DB.prepare("select 1 from users where name = 'Noa'").first()).toBeNull();
  });

  it("keeps the last passkey, also when two are removed at once, and logs what was removed", async () => {
    const key = await softPasskey();
    const { session } = await acceptInvite(await createInvite(env.DB, "viewer", null), "Alex", key);
    const others = await softPasskey();
    await acceptInvite(await createInvite(env.DB, "viewer", null), "Sam", others);
    await env.DB.prepare(
      "insert into passkeys (id, user_id, public_key, counter, label, created_at) select 'spare', user_id, public_key, 0, 'Mac', created_at from passkeys where id = ?",
    )
      .bind(key.id)
      .run();
    const csrf = /<meta name="csrf" content="([^"]+)"/.exec(await (await browserGet("/account", session)).text())![1]!;
    const remove = (id: string) => browserPost(`/account/passkeys/${id}/remove`, session!, { csrf });

    expect((await remove(others.id)).status).toBe(303);
    expect((await signInWith(others)).status).toBe(200);
    const answers = await Promise.all([remove(key.id), remove("spare")]);
    expect(answers.map((res) => res.status).sort()).toEqual([303, 400]);
    const late = answers.find((res) => res.status === 400)!;
    expect(await late.text()).toBe("Add another passkey before removing your last one.");

    const left = await env.DB.prepare(
      `select (select count(*) from passkeys p where p.user_id = s.user_id) as passkeys,
        (select count(*) from audit_events e where e.actor_id = s.user_id and e.action = 'passkey.remove') as logged
        from sessions s where s.id = ?`,
    )
      .bind(session!.split("=")[1])
      .first();
    expect(left).toEqual({ passkeys: 1, logged: 1 });
  });

  it("needs the CSRF token to add a passkey", async () => {
    const { cookie } = await sessionCookie("viewer");
    expect((await postJson("/account/passkeys/options", {}, { cookie })).status).toBe(403);
  });
});

describe("signing in on a phone from the account page", () => {
  it("shows a QR code for a one-time link that signs in as the same user", async () => {
    const viewer = await sessionCookie("viewer");
    const page = await (await browserPost("/account/phone-link", viewer.cookie, { csrf: viewer.csrf })).text();
    expect(page).toContain("<svg");
    const url = new RegExp(`${ORIGIN}/auth/link/[A-Za-z0-9_-]+`).exec(page)![0];
    const res = await SELF.fetch(url, { redirect: "manual" });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("url=/account#passkeys");
    const session = cookieFrom(res, "__Host-artifact_session").split("=")[1];
    const row = await env.DB.prepare("select user_id from sessions where id = ?")
      .bind(session)
      .first<{ user_id: string }>();
    expect(row?.user_id).toBe(viewer.userId);
    expect((await SELF.fetch(url, { redirect: "manual" })).status).toBe(403);
  });

  it("needs the CSRF token", async () => {
    const viewer = await sessionCookie("viewer");
    expect((await browserPost("/account/phone-link", viewer.cookie, { csrf: "wrong" })).status).toBe(403);
  });
});

describe("login links from the CLI", () => {
  async function approvedDevice() {
    const device = await createDevice();
    const owner = await sessionCookie("root");
    await env.DB.prepare("update devices set user_id = ? where id = ?").bind(owner.userId, device.id).run();
    return { device, owner };
  }

  it("signs the browser in as the user who approved the device, once", async () => {
    const { device, owner } = await approvedDevice();
    const created = await signedJson(device, "POST", "/api/v1/login-links", { next: "/a/abc" });
    expect(created.status).toBe(201);
    const { url } = (await created.json()) as { url: string };
    expect(url).toMatch(new RegExp(`^${ORIGIN}/auth/link/`));

    const res = await SELF.fetch(url, { redirect: "manual" });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('content="0;url=/a/abc"');
    const session = cookieFrom(res, "__Host-artifact_session");
    const row = await env.DB.prepare("select user_id, session_kind from sessions where id = ?")
      .bind(session.split("=")[1])
      .first<{ user_id: string; session_kind: string }>();
    expect(row?.user_id).toBe(owner.userId);
    expect(row?.session_kind).toBe("device");
    expect((await browserGet("/", session)).status).toBe(200);
    expect((await browserGet("/settings", session)).status).toBe(302);
    expect((await browserGet("/account", session)).status).toBe(302);

    expect((await SELF.fetch(url, { redirect: "manual" })).status).toBe(403);
  });

  it("lets in one of two browsers that follow a link at once", async () => {
    const { device } = await approvedDevice();
    const { url } = (await (await signedJson(device, "POST", "/api/v1/login-links", {})).json()) as { url: string };
    const answers = await Promise.all([1, 2].map(() => SELF.fetch(url, { redirect: "manual" })));
    expect(answers.map((res) => res.status).sort()).toEqual([200, 403]);
    expect(answers.map((res) => res.headers.getSetCookie().length).sort()).toEqual([0, 1]);
  });

  it("expires after two minutes", async () => {
    const { device } = await approvedDevice();
    const { url } = (await (await signedJson(device, "POST", "/api/v1/login-links", {})).json()) as { url: string };
    await env.DB.prepare("update login_links set expires_at = ?")
      .bind(new Date(Date.now() - 1000).toISOString())
      .run();
    expect((await SELF.fetch(url, { redirect: "manual" })).status).toBe(403);
  });

  it("does not send the browser off the site", async () => {
    const { device } = await approvedDevice();
    const { url } = (await (
      await signedJson(device, "POST", "/api/v1/login-links", { next: "//evil.example" })
    ).json()) as { url: string };
    expect(await (await SELF.fetch(url, { redirect: "manual" })).text()).toContain('content="0;url=/"');
  });

  it("rejects a control-character redirect and revokes an orphaned device", async () => {
    const { device } = await approvedDevice();
    const safe = await signedJson(device, "POST", "/api/v1/login-links", { next: "/\t/evil.example" });
    const { url } = (await safe.json()) as { url: string };
    expect(await (await SELF.fetch(url, { redirect: "manual" })).text()).toContain('content="0;url=/"');

    await env.DB.prepare("update devices set user_id = null where id = ?").bind(device.id).run();
    const denied = await signedJson(device, "POST", "/api/v1/login-links", {});
    expect(denied.status).toBe(403);
    const row = await env.DB.prepare("select revoked_at from devices where id = ?")
      .bind(device.id)
      .first<{ revoked_at: string | null }>();
    expect(row?.revoked_at).toBeTruthy();
  });

  it("makes one owner of a site that has none, also when a device asks for two links at once", async () => {
    await env.DB.prepare("delete from users").run();
    const device = await createDevice();
    const answers = await Promise.all([1, 2].map(() => signedJson(device, "POST", "/api/v1/login-links", {})));
    expect(answers.map((res) => res.status)).toEqual([201, 201]);
    const { results } = await env.DB.prepare(
      "select u.name, u.role, d.id as device from users u left join devices d on d.user_id = u.id",
    ).all();
    expect(results).toEqual([{ name: "Owner", role: "root", device: device.id }]);
  });

  it("needs a signed request", async () => {
    const res = await SELF.fetch(`${ORIGIN}/api/v1/login-links`, { method: "POST", body: "{}" });
    expect(res.status).toBe(401);
  });
});
