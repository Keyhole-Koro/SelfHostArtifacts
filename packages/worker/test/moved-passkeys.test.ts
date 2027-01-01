/** Signing in after the site has moved: with the passkeys that were made for the host where it was before. */
import { beforeEach, describe, expect, it } from "@codesk/testing";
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
const hostOf = async (key: SoftPasskey) =>
  (await env.DB.prepare("select rp_id from passkeys where id = ?").bind(key.id).first<{ rp_id: string | null }>())!
    .rp_id;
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
  expect(await hostOf(key)).toBe(PRESENT);
  await setHost(key, host);
  return { key, session: cookieFrom(res, "__Host-artifact_session"), noted: notedBy(res) };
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
/** The cookie that says of which host the passkey is that a browser has used or made last. */
const NOTED = "__Host-codesk_passkey_of";
const notedBy = (res: Response): string | undefined =>
  res.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith(`${NOTED}=`))
    ?.split(";")[0];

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
    expect(await hostOf(key)).toBe(FORMER);
    // One of the present host stays one.
    const { key: own } = await someone("Sam", null);
    expect((await signIn(ORIGIN, own)).status).toBe(200);
    expect(await hostOf(own)).toBe(PRESENT);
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
    expect((await browserGet("/auth/former")).headers.get("location")).toBe("/auth/login?next=%2Fauth%2Fformer");
  });
});

describe("the screen for signing in", () => {
  const LOGIN = "/auth/passkey/login/options";
  const OF_FORMER = `${LOGIN}?of=${FORMER}`;
  const OLDER = "older.example.com";
  const SIGN_IN = "Sign in with a passkey";

  const screen = async (path = "/auth/login?next=/a/x", headers: Record<string, string> = {}) => {
    const res = await SELF.fetch(ORIGIN + path, {
      headers: { "accept-language": "en", ...headers },
      redirect: "manual",
    });
    const html = await res.text();
    const [sheet, under] = html.split("</section>").map((part) => ({
      says: wordsOf(part.slice(Math.max(part.indexOf("<h1"), 0))),
      forms: [...part.matchAll(/<form [^>]*data-passkey[\s\S]*?<\/form>/g)].map(([form]) => ({
        says: wordsOf(`>${form}`),
        asks: /data-options="([^"]*)"/.exec(form)![1]!,
        instead: /data-instead="([^"]*)"/.exec(form)?.[1],
        hasKeys: form.includes("autofocus"),
      })),
    }));
    return { html, csp: res.headers.get("content-security-policy"), sheet: sheet!, under: under! };
  };
  /** For which hosts it asks: that of its button first, then those that stand below. */
  const asksFor = async (headers: Record<string, string> = {}) => {
    const { sheet, under } = await screen("/auth/login", headers);
    expect(sheet.forms.map(({ says }) => says)).toEqual([SIGN_IN]);
    return [...sheet.forms, ...under.forms].map(({ asks }) => asks.split("?of=")[1] ?? PRESENT);
  };
  /** As if a browser with this label had made it. */
  const madeBy = (key: SoftPasskey, label: string) =>
    env.DB.prepare("update passkeys set label = ? where id = ?").bind(label, key.id).run();

  it("is that of a site that has never moved when nobody has a passkey of a former host", async () => {
    await someone("Alex", PRESENT, "root");
    const { html, csp, sheet, under } = await screen();
    expect(sheet.says).toBe(`Sign in ${SIGN_IN}`);
    expect(sheet.forms).toEqual([{ says: SIGN_IN, asks: LOGIN, instead: undefined, hasKeys: true }]);
    expect(under.forms).toEqual([]);
    expect(csp).not.toContain("connect-src");
    env.FORMER_HOSTS = "";
    const plain = (html: string) => html.replaceAll(/nonce="[^"]*"/g, "");
    expect(plain(html)).toBe(plain((await screen()).html));
  });

  it("has one button, which looks for passkeys of the former host while all are of that", async () => {
    await someone("Alex", FORMER, "root");
    const { csp, sheet, under } = await screen();
    expect(sheet.says).toBe(`Sign in ${SIGN_IN}`);
    const instead = `${BEFORE}/auth/former?next=%2Fa%2Fx`;
    expect(sheet.forms).toEqual([{ says: SIGN_IN, asks: OF_FORMER, instead, hasKeys: true }]);
    // It may ask whether that host is there, before it leads there.
    expect(csp).toContain(`connect-src 'self' ${BEFORE};`);
    // Nobody can have one of the present host, so it is not named either.
    expect(under.forms).toEqual([]);
    expect(under.says).not.toContain("The button above");
    expect(under.says).toContain(
      `sign in at the address where it was made. You come back here signed in. Sign in at ${FORMER}`,
    );
  });

  it("has those of the other hosts below, for whoever finds none with it", async () => {
    await someone("Alex", FORMER, "root");
    await someone("Sam", PRESENT);
    const { sheet, under } = await screen();
    expect(sheet.forms.map(({ asks }) => asks)).toEqual([OF_FORMER]);
    expect(under.says).toMatch(
      new RegExp(
        `^Passkey not found\\? The button above looks for a passkey that was made at ${FORMER}\\. If yours was`,
      ),
    );
    expect(under.forms).toEqual([
      { says: "Use a passkey of localhost:8787", asks: LOGIN, instead: undefined, hasKeys: false },
    ]);
  });

  it("looks first for that of the host whose passkey was used last in this browser, or made", async () => {
    await someone("Alex", FORMER, "root");
    const { key, session, noted } = await someone("Sam", PRESENT);
    expect(noted).toBe(`${NOTED}=${PRESENT}`); // of the one that they have made with their invite
    expect(await asksFor()).toEqual([FORMER, PRESENT]);
    const used = await signIn(ORIGIN, key);
    const cookie = cookieFrom(used, NOTED);
    expect(cookie).toBe(noted);
    expect(used.headers.getSetCookie().find((one) => one.startsWith(NOTED))).toMatch(
      /HttpOnly; Secure; SameSite=Strict$/,
    );
    expect(await asksFor({ cookie })).toEqual([PRESENT, FORMER]);
    // It stays when they sign out.
    const csrf = /<meta name="csrf" content="([^"]+)"/.exec(await (await browserGet("/account", session)).text())![1]!;
    const out = await browserPost("/auth/logout", session, { csrf });
    expect([out.status, notedBy(out)]).toEqual([200, undefined]);

    // Another browser, in which one of the former host was used, and then a new one made.
    const { key: old } = await someone("Robin", FORMER);
    const signedIn = await signIn(ORIGIN, old, { of: FORMER });
    expect(notedBy(signedIn)).toBe(`${NOTED}=${FORMER}`);
    const theirs = cookieFrom(signedIn, "__Host-artifact_session");
    const token = /<meta name="csrf" content="([^"]+)"/.exec(await (await browserGet("/account", theirs)).text())![1]!;
    const headers = { cookie: theirs, "x-csrf": token };
    const asked = await post(ORIGIN, "/account/passkeys/options", {}, headers);
    const response = await (await softPasskey()).register(await asked.json(), ORIGIN);
    const both = `${theirs}; ${cookieFrom(asked, "__Host-artifact_webauthn")}`;
    const made = await post(ORIGIN, "/account/passkeys/verify", { response }, { ...headers, cookie: both });
    expect(notedBy(made)).toBe(`${NOTED}=${PRESENT}`);
  });

  it("does not go by a note of a host that is not the site's any more, or of which nobody has a passkey", async () => {
    await someone("Alex", FORMER, "root");
    for (const host of [OLDER, PRESENT, "evil.example", ""])
      expect(await asksFor({ cookie: `${NOTED}=${host}` })).toEqual([FORMER]);
    // Nor does a site write one that has never moved.
    env.FORMER_HOSTS = "";
    const { key, noted } = await someone("Sam", PRESENT);
    expect([noted, notedBy(await signIn(ORIGIN, key))]).toEqual([undefined, undefined]);
  });

  it("looks first for what a browser like this one has made", async () => {
    env.FORMER_HOSTS = `${OLDER}, ${FORMER}`;
    const { key: laptop } = await someone("Alex", FORMER, "root");
    await madeBy(laptop, "Linux · Chrome");
    const { key: tablet } = await someone("Alex", OLDER, "root");
    await madeBy(tablet, "iPhone / iPad · Safari");
    const { key: desk } = await someone("Sam", PRESENT);
    await madeBy(desk, "Windows · Edge");

    const chrome = (system: string, more = "") =>
      `Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36${more}`;
    const safari = (system: string, more = "") =>
      `Mozilla/5.0 (${system}) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.2${more} Safari/605.1.15`;
    const first = async (agent: string) => (await asksFor({ "user-agent": agent }))[0];
    expect(await first(chrome("X11; Linux x86_64"))).toBe(FORMER);
    expect(await first(safari("iPhone; CPU iPhone OS 19_2 like Mac OS X", " Mobile/15E148"))).toBe(OLDER);
    expect(await first(chrome("Windows NT 10.0; Win64; x64", " Edg/158.0.0.0"))).toBe(PRESENT);
    // The keeper of passkeys has them on other devices too. An iPad says that it is a Mac.
    expect(await first(safari("Macintosh; Intel Mac OS X 10_15_7"))).toBe(OLDER);
    expect(await first(chrome("Linux; Android 10; K"))).toBe(FORMER);
    expect(await first(chrome("Macintosh; Intel Mac OS X 10_15_7"))).toBe(FORMER);
    expect(await first("Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:152.0) Gecko/20100101 Firefox/152.0")).toBe(
      PRESENT,
    );
    // What it has used itself says more than that.
    const linux = { "user-agent": chrome("X11; Linux x86_64") };
    expect(await asksFor({ ...linux, cookie: `${NOTED}=${OLDER}` })).toEqual([OLDER, FORMER, PRESENT]);
  });

  it("goes by the owner where it knows nothing of a browser, and then by what was used last", async () => {
    env.FORMER_HOSTS = `${FORMER}, ${OLDER}`;
    const { key } = await someone("Alex", FORMER, "root");
    const { key: guest } = await someone("Sam", PRESENT);
    await someone("Robin", OLDER);
    const used = (one: SoftPasskey, at: string) =>
      env.DB.prepare("update passkeys set last_used_at = ? where id = ?").bind(at, one.id).run();
    await used(key, "2001-01-01T00:00:00.000Z");
    await used(guest, "2002-01-01T00:00:00.000Z"); // Robin has made theirs just now
    expect(await asksFor()).toEqual([FORMER, OLDER, PRESENT]);
    await used(guest, "2999-01-01T00:00:00.000Z");
    expect(await asksFor()).toEqual([FORMER, PRESENT, OLDER]);
  });

  it("supposes that a passkey is of a former host where it is not known, but offers the present one too", async () => {
    await someone("Alex", null, "root");
    expect(await asksFor()).toEqual([FORMER, PRESENT]);
    env.FORMER_HOSTS = `${FORMER}, ${OLDER}`;
    expect(await asksFor()).toEqual([FORMER, OLDER, PRESENT]);
    expect((await screen()).html.match(/\/auth\/former\?/g)!.length).toBe(4); // two buttons, and a link for each
  });

  it("asks for nothing by itself where a public page led to it, and speaks Japanese", async () => {
    await someone("Alex", FORMER, "root");
    await someone("Sam", PRESENT);
    const led = await screen("/auth/login?next=/&from=public");
    expect([...led.sheet.forms, ...led.under.forms].map(({ hasKeys }) => hasKeys)).toEqual([false, false]);
    const { sheet, under } = await screen("/auth/login", { "accept-language": "ja" });
    expect(sheet.says).toBe("ログイン パスキーでログイン");
    expect(under.forms.map(({ says }) => says)).toEqual(["localhost:8787 のパスキーを使う"]);
    expect(under.says).toContain(
      `上のボタンは、${FORMER} で作ったパスキーを探します。ほかのアドレスで作ったものは、ここから使えます。`,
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
    expect(api.headers.get("x-codesk-hosts")).toBe("localhost:8787, next.example.com");
    expect((await post(ORIGIN, `${LOGIN}?of=next.example.com`, {})).status).toBe(400);
    env.FORMER_HOSTS = FORMER;
    expect(await asksFor()).toEqual([FORMER, PRESENT]);
    expect((await screen()).html).not.toContain("next.example.com");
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
    // The site has chosen the host for them. Where that was wrong, a way leads back to the others.
    expect(html).toMatch(
      new RegExp(`<details id="no-passkey">.*href="${ORIGIN}/auth/login\\?next=%2Fa%2Fx"[^>]*>Sign in at localhost`),
    );
    expect(there.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");

    const res = await signIn(BEFORE, key, { next: "/a/x?v=2" });
    expect([res.status, signsIn(res)]).toEqual([200, false]);
    const { next } = (await res.json()) as { next: string };
    expect(next.startsWith(`${ORIGIN}/auth/link/`)).toBe(true);
    const led = await followLink(next);
    expect([led.status, signsIn(led)]).toEqual([200, true]);
    expect(await led.text()).toContain('data-to="/a/x?v=2"');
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
      expect(await (await followLink(to)).text()).toContain('data-to="/"');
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

  it("is pushed on nobody: whoever signs in with one of the former host is where they wanted, every time", async () => {
    const { key } = await someone("Alex");
    for (let time = 0; time < 2; time++)
      expect(await nextOf(await signIn(ORIGIN, key, { of: FORMER, next: "/a/x" }))).toBe("/a/x");
    // The address of the screen that asked about it leads on to where that did.
    const from = async (next: string) => (await browserGet(`/auth/passkey-here?next=${next}`)).headers.get("location");
    expect([await from("/a/x"), await from("//evil.example")]).toEqual(["/a/x", "/"]);
  });

  it("is made though the device holds one of the former host", async () => {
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
    const [asked, made] = [await options(), await softPasskey()];
    const response = await made.register(await asked.json(), ORIGIN);
    const cookie = `${session}; ${cookieFrom(asked, "__Host-artifact_webauthn")}`;
    const res = await post(ORIGIN, "/account/passkeys/verify", { response }, { ...headers, cookie });
    expect(await nextOf(res)).toMatch(/^\/account\?did=/);
    expect(await hostOf(made)).toBe(PRESENT);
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
