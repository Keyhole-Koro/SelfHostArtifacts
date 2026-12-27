/** Signing in after the site has moved: with the passkeys that were made for the host where it was before. */
import { beforeEach, describe, expect, it } from "@rolltop/testing";
import { createInvite } from "../src/accounts/invites.ts";
import { type SoftPasskey, softPasskey } from "./support/authenticator.ts";
import { browserGet, browserPost, followLink, ORIGIN } from "./support/helpers.ts";
import { wordsOf } from "./support/project.ts";
import { env, SELF } from "./support/runtime.ts";

const FORMER = "pages.example.com";
const BEFORE = `https://${FORMER}`;
const PRESENT = "localhost"; // as a passkey has it, without the port

const cookieFrom = (res: Response, name: string): string =>
  res.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith(`${name}=`))!
    .split(";")[0]!;
const post = (at: string, path: string, body: unknown, headers: Record<string, string> = {}, origin = at) =>
  SELF.fetch(at + path, {
    method: "POST",
    headers: { "content-type": "application/json", origin, ...headers },
    body: JSON.stringify(body),
  });
const passkeys = async (key: SoftPasskey) =>
  (await env.DB.prepare("select rp_id, told_for from passkeys where id = ?").bind(key.id).first<any>())!;
const setHost = (key: SoftPasskey, host: string | null) =>
  env.DB.prepare("update passkeys set rp_id = ? where id = ?").bind(host, key.id).run();

/** Somebody who came by an invite, with a passkey that the site has noted for `host`. */
async function someone(name: string, host: string | null = FORMER, role: "root" | "viewer" = "viewer") {
  const key = await softPasskey();
  const invite = `/invite/${await createInvite(env.DB, role, null)}`;
  const asked = await post(ORIGIN, `${invite}/options`, { name });
  const response = await key.register(await asked.json(), ORIGIN);
  const cookie = cookieFrom(asked, "__Host-artifact_webauthn");
  const res = await post(ORIGIN, `${invite}/verify`, { name, response }, { cookie });
  expect(res.status).toBe(200);
  expect(await passkeys(key)).toEqual({ rp_id: PRESENT, told_for: null });
  await setHost(key, host);
  return { key, session: cookieFrom(res, "__Host-artifact_session") };
}

/** Signs in at `at` with a passkey of the host `of`. `origin`: what the browser says of the page that asked. */
async function signIn(at: string, key: SoftPasskey, { of, origin = at, next = "/issues?q=x" } = {} as Asked) {
  const asked = await post(at, `/auth/passkey/login/options${of ? `?of=${of}` : ""}`, {});
  expect(asked.status).toBe(200);
  const response = await key.authenticate(await asked.json(), origin);
  const cookie = cookieFrom(asked, "__Host-artifact_webauthn");
  return post(at, `/auth/passkey/login/verify?next=${encodeURIComponent(next)}`, { response }, { cookie });
}
interface Asked {
  of?: string;
  origin?: string;
  next?: string;
}
const signsIn = (res: Response) => res.headers.getSetCookie().some((one) => one.startsWith("__Host-artifact_session="));
const HERE = "/auth/passkey-here?next=";

beforeEach(async () => {
  env.FORMER_HOSTS = FORMER;
  env.NEXT_HOST = "";
  env.DEV_LOGIN = "";
  await env.DB.prepare("delete from users").run();
});

describe("a passkey of the former host", () => {
  it("signs in where the site is now, and the site notes which host it is of", async () => {
    const { key } = await someone("Alex", null);
    const res = await signIn(ORIGIN, key, { of: FORMER });
    expect([res.status, signsIn(res)]).toEqual([200, true]);
    expect(await passkeys(key)).toMatchObject({ rp_id: FORMER });
    // One of the present host stays one.
    const { key: own } = await someone("Sam", null);
    expect((await signIn(ORIGIN, own)).status).toBe(200);
    expect(await passkeys(own)).toMatchObject({ rp_id: PRESENT });
  });

  it("is asked for only of a host that is or was the site's", async () => {
    const options = async (at: string, query = "") => {
      const res = await post(at, `/auth/passkey/login/options${query}`, {});
      const body = (await res.json()) as any;
      return res.ok ? body.rpId : [res.status, res.headers.get("x-refused")];
    };
    expect(await options(ORIGIN)).toBe(PRESENT);
    expect(await options(ORIGIN, "?of=localhost:8787")).toBe(PRESENT);
    expect(await options(ORIGIN, `?of=${FORMER}`)).toBe(FORMER);
    expect(await options(ORIGIN, "?of=evil.example")).toEqual([400, "unknown_host"]);
    expect(await options(BEFORE)).toBe(FORMER);
    expect(await options(BEFORE, "?of=localhost:8787")).toEqual([400, "unknown_host"]);
  });

  it("is taken only for the origin that was asked, and the former host takes no passkey of the present one", async () => {
    const { key } = await someone("Alex");
    // A page of the former host cannot sign in at the present one, nor the other way round.
    expect((await signIn(ORIGIN, key, { of: FORMER, origin: BEFORE })).status).toBe(403);
    expect((await signIn(BEFORE, key, { origin: ORIGIN })).status).toBe(403);
    const asked = await post(BEFORE, "/auth/passkey/login/options", {});
    const forPresent = { ...((await asked.json()) as object), rpId: PRESENT };
    const response = await key.authenticate(forPresent, BEFORE);
    const cookie = cookieFrom(asked, "__Host-artifact_webauthn");
    expect((await post(BEFORE, "/auth/passkey/login/verify", { response }, { cookie })).status).toBe(403);
    expect((await signIn(BEFORE, key, {})).status).toBe(200);
  });

  it("is not taken any more when the site gives up that host, and nothing speaks of hosts", async () => {
    const { key } = await someone("Alex");
    env.FORMER_HOSTS = "";
    expect((await post(ORIGIN, `/auth/passkey/login/options?of=${FORMER}`, {})).status).toBe(400);
    const asked = await post(ORIGIN, "/auth/passkey/login/options", {});
    const response = await key.authenticate({ ...((await asked.json()) as object), rpId: FORMER }, ORIGIN);
    const cookie = cookieFrom(asked, "__Host-artifact_webauthn");
    expect((await post(ORIGIN, "/auth/passkey/login/verify", { response }, { cookie })).status).toBe(403);
    expect(await (await browserGet("/auth/login")).text()).not.toContain(FORMER);
    for (const path of ["/auth/former", "/auth/passkey-here"])
      expect((await browserGet(path)).headers.get("location")).toBe(`/auth/login?next=${encodeURIComponent(path)}`);
  });
});

describe("the screen for signing in", () => {
  const screen = async (path = "/auth/login?next=/a/x", lang = "en") => {
    const res = await SELF.fetch(ORIGIN + path, { headers: { "accept-language": lang }, redirect: "manual" });
    const html = await res.text();
    const forms = [...html.matchAll(/<form [^>]*data-passkey[\s\S]*?<\/form>/g)].map(([form]) => form);
    return {
      html,
      csp: res.headers.get("content-security-policy"),
      buttons: forms.map((form) => wordsOf(`>${form}`)),
      asks: forms.map((form) => /data-options="([^"]*)"/.exec(form)![1]!),
      first: forms.map((form) => form.includes("autofocus")),
      instead: forms.map((form) => /data-instead="([^"]*)"/.exec(form)?.[1]),
    };
  };
  const OF_FORMER = `Use a passkey of ${FORMER}`;
  const OF_PRESENT = "Use a passkey of localhost:8787";
  const LOGIN = "/auth/passkey/login/options";

  it("is as before when nobody has a passkey of a former host, but for the way there", async () => {
    await someone("Alex", PRESENT, "root");
    const { buttons, asks, html } = await screen();
    expect([buttons, asks]).toEqual([["Sign in with a passkey"], [LOGIN]]);
    expect(html).toContain(`href="${BEFORE}/auth/former?next=%2Fa%2Fx"`);
    expect(wordsOf(html)).toContain(
      `If your passkey was made at ${FORMER} and this browser does not find it, use it there.`,
    );
    env.FORMER_HOSTS = "";
    const without = await screen();
    expect(without.csp).not.toContain("connect-src");
    expect(without.buttons).toEqual(buttons);
    expect(without.html).not.toContain("/auth/former");
  });

  it("has a button for each host: the former one first, until the owner has a passkey of the present one", async () => {
    const { key } = await someone("Alex", null, "root");
    const before = await screen();
    expect(before.buttons).toEqual([OF_FORMER, OF_PRESENT]);
    expect(before.first).toEqual([true, false]);
    // It may ask whether that host is there, before it leads there.
    expect(before.csp).toContain(`connect-src 'self' ${BEFORE};`);
    expect(before.asks).toEqual([`${LOGIN}?of=${FORMER}`, LOGIN]);
    expect(before.instead).toEqual([`${BEFORE}/auth/former?next=%2Fa%2Fx`, undefined]);
    expect(wordsOf(before.html)).toContain(
      `This site also has the address ${FORMER}. A passkey made there signs you in here too.`,
    );
    // A guest with one of the present host does not change what the owner needs.
    const { key: guest } = await someone("Sam", PRESENT);
    expect((await screen()).buttons).toEqual([OF_FORMER, OF_PRESENT]);
    await setHost(key, PRESENT);
    await setHost(guest, FORMER);
    const after = await screen();
    expect([after.buttons, after.first]).toEqual([
      [OF_PRESENT, OF_FORMER],
      [true, false],
    ]);
  });

  it("asks for nothing by itself where a public page led to it, and speaks Japanese", async () => {
    await someone("Alex", FORMER, "root");
    expect((await screen("/auth/login?next=/&amp;from=public".replace("&amp;", "&"))).first).toEqual([false, false]);
    const { html, buttons } = await screen("/auth/login", "ja");
    expect(buttons).toEqual([`${FORMER} のパスキーを使う`, "localhost:8787 のパスキーを使う"]);
    expect(wordsOf(html)).toContain(
      `このサイトには ${FORMER} というアドレスもあります。そこで作ったパスキーでも、ここにログインできます。`,
    );
  });

  it("goes on once by itself, as a browser may keep the cookie back that comes from a former host", async () => {
    await someone("Alex", FORMER, "root");
    const typed = { "sec-fetch-dest": "document", "sec-fetch-site": "none" };
    const ask = async (headers: Record<string, string>) =>
      (await SELF.fetch(`${ORIGIN}/auth/login?next=/a/x`, { headers })).text();
    expect(await ask(typed)).toContain('data-to="/a/x"');
    expect(await ask({ ...typed, "sec-fetch-site": "same-origin" })).toContain("data-passkey");
    env.FORMER_HOSTS = "";
    expect(await ask(typed)).toContain("data-passkey");
  });

  it("is so with the other screens that ask who is signed in, and no link is used up by it", async () => {
    const { key } = await someone("Alex", FORMER, "root");
    const { next } = (await (await signIn(BEFORE, key)).json()) as { next: string };
    const ask = async (path: string, site: string) =>
      SELF.fetch(ORIGIN + path, { headers: { "sec-fetch-dest": "document", "sec-fetch-site": site } });
    const { pathname } = new URL(next);
    for (const path of [pathname, "/auth/logout"]) {
      const first = await ask(path, "none");
      expect(signsIn(first), path).toBe(false);
      expect(await first.text(), path).toContain(`data-to="${path}"`);
    }
    expect(wordsOf(await (await ask("/auth/logout", "same-origin")).text())).toContain("Signed out");
    expect(signsIn(await ask(pathname, "same-origin"))).toBe(true);
  });

  it("is as before while the site is only about to move: nobody can have a passkey of that host yet", async () => {
    await someone("Alex", null, "root");
    env.FORMER_HOSTS = "";
    const without = await screen();
    env.NEXT_HOST = "next.example.com";
    const about = await screen();
    const plain = (html: string) => html.replaceAll(/nonce="[^"]*"/g, "");
    expect(plain(about.html)).toBe(plain(without.html));
    // It leads here already, and programs hear of it.
    const there = await SELF.fetch("https://next.example.com/a/x", { redirect: "manual" });
    expect([there.status, there.headers.get("location")]).toEqual([302, `${ORIGIN}/a/x`]);
    const api = await SELF.fetch(`${ORIGIN}/api/v1/artifacts`);
    expect(api.headers.get("x-rolltop-hosts")).toBe("localhost:8787, next.example.com");
    expect((await post(ORIGIN, `${LOGIN}?of=next.example.com`, {})).status).toBe(400);
    env.FORMER_HOSTS = FORMER;
    expect((await screen()).buttons).toEqual([OF_FORMER, OF_PRESENT]);
    expect((await screen()).html).not.toContain("next.example.com");
  });

  it("has one for each of several former hosts", async () => {
    env.FORMER_HOSTS = `${FORMER}, older.example.com, unused.example.com`;
    await someone("Alex", FORMER, "root");
    await someone("Sam", "older.example.com");
    const { buttons, html } = await screen();
    expect(buttons).toEqual([OF_FORMER, "Use a passkey of older.example.com", OF_PRESENT]);
    expect(wordsOf(html)).toContain(`This site also has the addresses ${FORMER} and older.example.com.`);
    expect(html.match(/\/auth\/former\?/g)!.length).toBe(5); // the two buttons, and a link for each of the three
  });
});

describe("signing in at the former host", () => {
  it("shows one button there, and begins no session: it leads to the present host with a link that works once", async () => {
    const { key } = await someone("Alex", FORMER, "root");
    const there = await SELF.fetch(`${BEFORE}/auth/former?next=%2Fa%2Fx`, { redirect: "manual" });
    expect(there.status).toBe(200);
    const html = await there.text();
    expect(wordsOf(html)).toContain(
      "This is another address of the site. With your passkey you go on to localhost:8787.",
    );
    expect(html.match(/data-passkey=/g)).toHaveLength(1);
    expect(there.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");

    const res = await signIn(BEFORE, key, { next: "/a/x?v=2" });
    expect([res.status, signsIn(res)]).toEqual([200, false]);
    const { next } = (await res.json()) as { next: string };
    expect(next.startsWith(`${ORIGIN}/auth/link/`)).toBe(true);
    const led = await followLink(next);
    expect([led.status, signsIn(led)]).toEqual([200, true]);
    expect(await led.text()).toContain(`data-to="${HERE}${encodeURIComponent("/a/x?v=2")}"`);
    const session = await browserGet("/account", cookieFrom(led, "__Host-artifact_session"));
    expect(session.status).toBe(200); // as with the passkey itself
    expect((await followLink(next)).status).toBe(403);

    const logged = await env.DB.prepare(
      "select actor_type, target_id, metadata from audit_events where action = 'auth.passkey_link_create' and target_id in (select id from users)",
    ).all<any>();
    const user = await env.DB.prepare("select id from users").first<any>();
    expect(logged.results).toEqual([
      { actor_type: "anonymous", target_id: user.id, metadata: JSON.stringify({ host: FORMER }) },
    ]);
  });

  it("leads nowhere else, and its link ends with the passkey", async () => {
    const { key, session } = await someone("Alex");
    for (const next of ["https://evil.example/", "//evil.example", "/\\evil.example"]) {
      const { next: to } = (await (await signIn(BEFORE, key, { next })).json()) as any;
      expect(await (await followLink(to)).text()).toContain(`data-to="${HERE}%2F"`);
    }
    const { next } = (await (await signIn(BEFORE, key)).json()) as any;
    await env.DB.prepare(
      "insert into passkeys (id, user_id, public_key, counter, label, created_at) select 'spare', user_id, public_key, 0, 'Mac', created_at from passkeys where id = ?",
    )
      .bind(key.id)
      .run();
    const csrf = /<meta name="csrf" content="([^"]+)"/.exec(await (await browserGet("/account", session)).text())![1]!;
    expect((await browserPost(`/account/passkeys/${key.id}/remove`, session, { csrf })).status).toBe(303);
    expect((await followLink(next)).status).toBe(403);
  });

  it("is only there: at the present host its address is the one for signing in", async () => {
    await someone("Alex");
    expect((await browserGet("/auth/former?next=/a/x")).headers.get("location")).toBe("/auth/login?next=%2Fa%2Fx");
    expect((await browserGet("/auth/former?next=//evil.example")).headers.get("location")).toBe("/auth/login?next=%2F");
  });
});

describe("a new passkey for the present host", () => {
  const nextOf = async (res: Response) => ((await res.json()) as { next: string }).next;

  it("is offered once, whichever passkey of theirs it was, and not to who has one", async () => {
    const { key } = await someone("Alex");
    const second = await softPasskey();
    await env.DB.prepare(
      "insert into passkeys (id, user_id, public_key, counter, label, created_at, rp_id) select ?, user_id, public_key, 0, 'Mac', created_at, rp_id from passkeys where id = ?",
    )
      .bind(second.id, key.id)
      .run();
    const res = await signIn(ORIGIN, key, { of: FORMER, next: "/a/x" });
    const session = cookieFrom(res, "__Host-artifact_session");
    const next = await nextOf(res);
    expect(next).toBe(`${HERE}%2Fa%2Fx`);
    const shown = await browserGet(next, session);
    expect(shown.status).toBe(200);
    const html = await shown.text();
    expect(wordsOf(html)).toContain(
      `You signed in with a passkey made at ${FORMER}. It goes on working as long as that address leads here.`,
    );
    expect(html).toContain('data-verify="/account/passkeys/verify?next=%2Fa%2Fx"');
    expect(html).toMatch(/<a [^>]*href="\/a\/x"[^>]*>Later<\/a>/);
    expect(html).toContain('<meta name="csrf"');
    for (const one of [key, second]) expect((await passkeys(one)).told_for).toBe(PRESENT);
    expect((await browserGet(next, session)).headers.get("location")).toBe("/a/x");
    expect(await nextOf(await signIn(ORIGIN, key, { of: FORMER, next: "/a/x" }))).toBe("/a/x");

    const { key: old } = await someone("Sam");
    await env.DB.prepare(
      "insert into passkeys (id, user_id, public_key, counter, label, created_at, rp_id) select 'new', user_id, public_key, 0, 'Mac', created_at, ? from passkeys where id = ?",
    )
      .bind(PRESENT, old.id)
      .run();
    expect(await nextOf(await signIn(ORIGIN, old, { of: FORMER, next: "/a/x" }))).toBe("/a/x");
  });

  it("names the address that it is for, and is offered once more when the site has moved on", async () => {
    // It may be the address of old to which the site has come back: nothing says that one is new, or the other one old.
    const { key } = await someone("Alex");
    const at = async (host: string, headers = {}) => {
      env.APP_HOST = host;
      const res = await signIn(`https://${host}`, key, { of: FORMER, next: "/a/x" });
      const cookie = cookieFrom(res, "__Host-artifact_session");
      const next = await nextOf(res);
      const shown =
        next.startsWith(HERE) && (await SELF.fetch(`https://${host}${next}`, { headers: { cookie, ...headers } }));
      return shown ? wordsOf(await shown.text()) : next;
    };
    const { APP_HOST } = env;
    try {
      const said = await at("rolltop.example.com");
      expect(said).toContain("Create a passkey for rolltop.example.com You signed in");
      expect(said).not.toMatch(/\b(new|old|former) address/i);
      expect(await at("rolltop.example.com")).toBe("/a/x");
      const ja = await at("third.example.com", { "accept-language": "ja" });
      expect(ja).toContain("third.example.com のパスキーを作りませんか");
      expect(ja).toContain(`third.example.com のパスキーを作っておくと、${FORMER} がなくなっても困りません。`);
      expect(ja).not.toMatch(/新しいアドレス|前のアドレス/);
      expect(await at("third.example.com")).toBe("/a/x");
    } finally {
      env.APP_HOST = APP_HOST!;
    }
  });

  it("is made though the device holds one of the former host, and leads on to where they wanted", async () => {
    const { key, session } = await someone("Alex");
    const csrf = /<meta name="csrf" content="([^"]+)"/.exec(await (await browserGet("/account", session)).text())![1]!;
    const headers = { cookie: session, "x-csrf": csrf };
    const options = async () => post(ORIGIN, "/account/passkeys/options", {}, headers);
    const excluded = async () => ((await (await options()).json()) as any).excludeCredentials.map((one: any) => one.id);
    expect(await excluded()).toEqual([]);
    await setHost(key, PRESENT);
    expect(await excluded()).toEqual([key.id]);
    await setHost(key, null);
    expect(await excluded()).toEqual([]);
    env.FORMER_HOSTS = "";
    expect(await excluded()).toEqual([key.id]);

    env.FORMER_HOSTS = FORMER;
    const add = async (next: string) => {
      const [asked, made] = [await options(), await softPasskey()];
      const response = await made.register(await asked.json(), ORIGIN);
      const cookie = `${session}; ${cookieFrom(asked, "__Host-artifact_webauthn")}`;
      return nextOf(await post(ORIGIN, `/account/passkeys/verify${next}`, { response }, { ...headers, cookie }));
    };
    expect(await add("?next=%2Fa%2Fx")).toBe("/a/x");
    expect(await add("?next=https://evil.example")).toBe("/");
    expect(await add("")).toMatch(/^\/account\?did=/);
  });

  it("is told from the others in the account, and the last one that works cannot be removed", async () => {
    const { key, session } = await someone("Alex");
    const account = async (lang = "en") =>
      wordsOf(
        await (await SELF.fetch(`${ORIGIN}/account`, { headers: { cookie: session, "accept-language": lang } })).text(),
      );
    expect(await account()).toContain(`Made at ${FORMER}`);
    expect(await account("ja")).toContain(`${FORMER} で作成`);
    await env.DB.prepare(
      "insert into passkeys (id, user_id, public_key, counter, label, created_at, rp_id) select 'spare', user_id, public_key, 0, 'Mac', created_at, ? from passkeys where id = ?",
    )
      .bind(PRESENT, key.id)
      .run();
    expect((await account()).match(/Made at/g)).toHaveLength(1);

    // The former host is given up: its passkey opens nothing, and does not count.
    env.FORMER_HOSTS = "";
    expect(await account()).toContain(
      `Made at ${FORMER}. That address does not lead here any more, so it cannot sign you in.`,
    );
    const csrf = /<meta name="csrf" content="([^"]+)"/.exec(await (await browserGet("/account", session)).text())![1]!;
    const remove = (id: string) => browserPost(`/account/passkeys/${id}/remove`, session, { csrf });
    expect((await remove("spare")).status).toBe(400);
    expect((await remove(key.id)).status).toBe(303);
    expect(await env.DB.prepare("select count(*) as n from passkeys").first()).toEqual({ n: 1 });
  });
});
