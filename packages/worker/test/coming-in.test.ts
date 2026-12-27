/** What people read who come in, go out, or let a computer in. How a passkey works is in passkeys.test.ts. */
import { beforeAll, beforeEach, describe, expect, it } from "@rolltop/testing";
import { sha256Hex } from "../src/core/encoding.ts";
import { browserGet, browserPost, createTestUser, ORIGIN, sessionCookie } from "./support/helpers.ts";
import { wordsOf } from "./support/project.ts";
import { env, SELF } from "./support/runtime.ts";

const JAPANESE = { "accept-language": "ja" };

/** What a screen says, on its sheet and under it, and where it leads. */
async function read(answer: Response) {
  const html = await answer.text();
  return {
    status: answer.status,
    language: /<html lang="(.*?)"/.exec(html)?.[1],
    sheet: wordsOf(html.slice(html.indexOf("<section"), html.indexOf("</section>"))),
    under: wordsOf(html.slice(html.indexOf('<div class="soft"'), html.indexOf("</main>"))),
    ways: [...html.matchAll(/<a class="btn[^"]*" href="([^"]*)"/g)].map(([, href]) => href),
    buttons: [...html.matchAll(/<button[^>]*>([^<]*)/g)].map(([, says]) => says),
    html,
  };
}
const look = async (path: string, cookie?: string, headers: Record<string, string> = JAPANESE) =>
  read(await browserGet(path, cookie, headers));

/** An invite as the site keeps it. */
async function invite(role: "root" | "viewer", expires_at = "2999-01-01"): Promise<string> {
  const token = crypto.randomUUID();
  await env.DB.prepare("insert into invites (token_hash, role, expires_at) values (?, ?, ?)")
    .bind(await sha256Hex(token), role, expires_at)
    .run();
  return `/invite/${token}`;
}

/** The site does what `npx wrangler dev` does not: it asks who somebody is. */
beforeAll(() => {
  env.DEV_LOGIN = undefined;
});

describe("the screen for signing in", () => {
  it("says whom to ask while the site has no owner, and has no button that leads nowhere", async () => {
    const screen = await look("/auth/login");
    expect(screen).toMatchObject({ status: 200, language: "ja", buttons: [], under: "" });
    expect(screen.sheet).toBe(
      "ログイン このサイトには、まだオーナーがいません。 pnpm run deploy が表示した、オーナー用のリンクを開いてください。",
    );
  });

  describe("with an owner", () => {
    beforeAll(() => createTestUser("root"));

    it("asks for a passkey, and says how to get one", async () => {
      const screen = await look("/auth/login?next=/p/Harbor%20Pilots");
      expect(screen).toMatchObject({ sheet: "ログイン パスキーでログイン", buttons: ["パスキーでログイン"] });
      expect(screen.under).toMatch(/^この端末にパスキーがないとき 招待された人は、.*「アカウント」でQRコードを表示し/);
      expect(screen.html).toContain(
        `data-verify="/auth/passkey/login/verify?next=${encodeURIComponent("/p/Harbor%20Pilots")}"`,
      );
      expect((await look("/auth/login", undefined, {})).sheet).toBe("Sign in Sign in with a passkey");
    });

    it("asks nobody whom another site has led here before it knows that they are not signed in", async () => {
      const headers = { ...JAPANESE, "sec-fetch-site": "cross-site", "sec-fetch-dest": "document" };
      const screen = await look("/auth/login?next=/p/Harbor", undefined, headers);
      expect(screen).toMatchObject({ status: 200, sheet: "開いています… 続ける", ways: ["/p/Harbor"] });
      // A script leads on, which takes along what stands after "#" in the address. Without scripts the browser does.
      expect(screen.html).toMatch(
        /<script src="(\/assets\/going-on\.js\?\w{8})" data-to="\/p\/Harbor"><\/script><noscript><meta http-equiv="refresh" content="0;url=\/p\/Harbor"><\/noscript>/,
      );
      const script = await browserGet(/<script src="(.*?)" data-to/.exec(screen.html)?.[1] ?? "");
      expect(script.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
      expect(await script.text()).toContain("location.replace(");
      const back = { ...headers, "sec-fetch-site": "same-origin" }; // as nobody is, and what comes now is from here
      expect((await look("/auth/login?next=/p/Harbor", undefined, back)).sheet).toBe("ログイン パスキーでログイン");
    });

    it("leads whoever is signed in with a passkey on, and tells who came in by a computer's link why they are asked", async () => {
      const { cookie, userId } = await sessionCookie("root");
      for (const [asked, leadsTo] of [
        ["/auth/login?next=/settings", "/settings"],
        ["/auth/login", "/"],
        ["/auth/login?next=//elsewhere.example/", "/"],
        [`/auth/login?next=${encodeURIComponent("/auth/login?next=/settings")}`, "/auth/login?next=/settings"],
      ] as const) {
        const answer = await browserGet(asked, cookie);
        expect([answer.status, answer.headers.get("location")], asked).toEqual([302, leadsTo]);
      }
      await env.DB.prepare("update sessions set session_kind = 'device' where user_id = ?").bind(userId).run();
      const screen = await look("/auth/login?next=/settings", cookie);
      expect(screen.sheet).toBe(
        "ログイン パソコンからのリンクで入っているので、いまは見ることしかできません。続けるには、パスキーでログインしてください。 パスキーでログイン",
      );
    });
  });
});

describe("a reader of a public page who follows a link into the site", () => {
  const asked = (page: string) => `/auth/login?next=${encodeURIComponent(page)}&from=public`;
  const there = "/a/0123456789abcdef";

  it("is told that this is not public and whom to ask, the same whatever is at the address", async () => {
    await createTestUser("root");
    const screen = await look(asked(there));
    expect(screen).toMatchObject({ status: 200, language: "ja", buttons: ["パスキーでログイン"] });
    expect(screen.sheet).toBe(
      "このリンクの先は、公開されていません 読んでいたページは公開されています。このリンクの先はサイトの中で、ログインした人だけが見られます。見る必要があるときは、ページを送ってくれた人に頼んでください。 アカウントのある人は、ここからログインできます。 パスキーでログイン",
    );
    expect((await look(asked(there), undefined, {})).sheet).toBe(
      "This link is not public The page that you were reading is public. This link leads on into the site, and the site is only for people who are signed in. If you need to see more, ask the person who sent you the page. If you have an account here, sign in. Sign in with a passkey",
    );
    // After the passkey the address is the page's own.
    expect(screen.html).toContain(`data-verify="/auth/passkey/login/verify?next=${encodeURIComponent(there)}"`);
    const other = await look(asked("/a/fedcba9876543210"));
    expect(other.html.replaceAll("fedcba9876543210", "0123456789abcdef")).toBe(screen.html);
  });

  it("is asked who they are only after the browser has said whether they are signed in, and then led on", async () => {
    // The script of the public page sends them here, from its sandbox.
    const leaving = (page: string) => `/auth/from-public?next=${encodeURIComponent(page)}`;
    const { cookie, userId } = await sessionCookie("viewer");
    for (const known of [undefined, cookie]) {
      const first = await look(leaving(there), known);
      expect(first).toMatchObject({ status: 200, sheet: "開いています… 続ける" });
      expect(first.html).toContain(` data-to="/auth/login?next=%2Fa%2F0123456789abcdef&amp;from=public"></script>`);
    }
    expect((await look(leaving("//elsewhere.example/"))).ways).toEqual(["/auth/login?next=%2F&amp;from=public"]);
    for (const kind of ["full", "device"]) {
      await env.DB.prepare("update sessions set session_kind = ? where user_id = ?").bind(kind, userId).run();
      const answer = await browserGet(asked(there), cookie);
      expect([answer.status, answer.headers.get("location")], kind).toEqual([302, there]);
    }
    expect((await browserGet(asked("//elsewhere.example/"), cookie)).headers.get("location")).toBe("/");
    expect((await look(asked("//elsewhere.example/"))).html).not.toContain("elsewhere.example");
  });
});

describe("a link that signs in", () => {
  async function link(next: string, { kind = "full", of }: { kind?: string; of?: string } = {}): Promise<string> {
    const token = crypto.randomUUID();
    await env.DB.prepare(
      "insert into login_links (token_hash, user_id, next, expires_at, session_kind) values (?, ?, ?, '2999-01-01', ?)",
    )
      .bind(await sha256Hex(token), of ?? (await createTestUser("root")), next, kind)
      .run();
    return `/auth/link/${token}`;
  }
  /** What a browser gets that comes from a terminal or a QR code, and from no other site. */
  const FROM_OUTSIDE = { ...JAPANESE, "sec-fetch-site": "none" };
  const signsIn = (answer: Response) => /^__Host-artifact_session=[^;]/.test(answer.headers.get("set-cookie") ?? "");

  it("goes on by itself to where it leads, once", async () => {
    const path = await link("/a/0123456789abcdef?comments=1&at=2");
    const answer = await browserGet(path, undefined, FROM_OUTSIDE);
    expect(answer.headers.get("set-cookie")).toMatch(/^__Host-artifact_session=.+SameSite=Strict/);
    const screen = await read(answer);
    expect(screen).toMatchObject({ status: 200, sheet: "ログインしました 続ける" });
    const next = "/a/0123456789abcdef?comments=1&amp;at=2";
    expect(screen.ways).toEqual([next]);
    expect(screen.html).toContain(` data-to="${next}"></script>`);
    expect(screen.html).toContain(`<noscript><meta http-equiv="refresh" content="0;url=${next}"></noscript>`);

    expect(await look(path)).toMatchObject({
      status: 403,
      sheet:
        "このログイン用リンクは、もう使えません リンクは2分以内に1回だけ使えます。リンクかQRコードを、もう一度作ってください。 ログイン",
      ways: ["/auth/login"],
    });
  });

  it("never leads to another site", async () => {
    const { html, ways } = await look(await link("//elsewhere.example/"), undefined, FROM_OUTSIDE);
    expect(ways).toEqual(["/"]);
    expect(html).not.toContain("elsewhere");
  });

  it("asks whoever another site has led here, because the browser does not say then who is signed in", async () => {
    const path = await link("/p/Harbor", { of: await createTestUser("viewer") });
    for (const from of ["cross-site", undefined]) {
      const answer = await browserGet(path, undefined, { ...JAPANESE, ...(from && { "sec-fetch-site": from }) });
      expect(answer.headers.getSetCookie()).toEqual([]);
      const screen = await read(answer);
      expect(screen.sheet).toBe(
        "Viewerとしてログインしますか？ 開いたのは、このブラウザでログインするためのリンクです。 ログイン",
      );
      expect(screen.html).not.toContain("http-equiv");
    }
    expect((await browserPost(path, "", {}, "https://elsewhere.example")).status).toBe(403);
    const answer = await browserPost(path, "", {});
    expect(signsIn(answer)).toBe(true);
    expect((await read(answer)).ways).toEqual(["/p/Harbor"]);
  });

  it("does not make somebody else of whoever is signed in, unless they agree", async () => {
    const alex = await sessionCookie("root");
    const path = await link("/p/Harbor", { of: await createTestUser("viewer") });
    const asks =
      "Viewerとしてログインしますか？ このブラウザでは、Owner（オーナー）としてログインしています。このリンクはViewer（ゲスト）用で、切り替えたあとにすることは、その人がしたことになります。 切り替えない 切り替える";
    expect(await look(path, alex.cookie, FROM_OUTSIDE)).toMatchObject({
      status: 200,
      sheet: asks,
      ways: ["/p/Harbor"],
    });
    // As when another site led here: then only the form that is sent from our page brings the cookie.
    const unasked = await browserPost(path, alex.cookie, { csrf: "" }, ORIGIN, JAPANESE);
    expect(unasked.headers.getSetCookie()).toEqual([]);
    expect((await read(unasked)).sheet).toBe(asks);
    expect((await browserGet("/", alex.cookie)).status).toBe(200);

    expect(signsIn(await browserPost(path, alex.cookie, { csrf: alex.csrf }))).toBe(true);
    expect((await browserGet("/", alex.cookie)).status).toBe(302);
    expect((await browserPost(path, alex.cookie, { csrf: alex.csrf })).status).toBe(403);
  });

  it("leaves whoever may do more signed in as they are, and lets others do more", async () => {
    const { cookie, userId } = await sessionCookie("root");
    for (const kind of ["device", "full"]) {
      const answer = await browserGet(await link("/p/Harbor", { of: userId, kind }), cookie, FROM_OUTSIDE);
      expect(answer.headers.getSetCookie()).toEqual([]);
      expect((await read(answer)).ways).toEqual(["/p/Harbor"]);
    }
    await env.DB.prepare("update sessions set session_kind = 'device' where user_id = ?").bind(userId).run();
    expect(signsIn(await browserGet(await link("/", { of: userId }), cookie, FROM_OUTSIDE))).toBe(true);
    const { results } = await env.DB.prepare("select session_kind from sessions where user_id = ?").bind(userId).all();
    expect(results).toEqual([{ session_kind: "full" }]);
  });
});

describe("an invite", () => {
  it("tells the future owner and everybody else what they can do here", async () => {
    const owner = await look(await invite("root"));
    expect(owner.sheet).toMatch(
      /^このサイトのオーナーになる オーナーは、人を招待し、.* 名前 ほかの人にも表示されます。 パスキーを作る$/,
    );
    expect(owner.under).toBe("指紋、顔、端末のパスコードのどれかで確かめます。パスワードはありません。");
    const guest = await look(await invite("viewer"), undefined, {});
    expect(guest.sheet).toBe(
      "You are invited Choose a name and create a passkey, and you see the pages and issues that are shared here. Your name Others see it. Create a passkey",
    );
  });

  it("that has ended leads whoever has a passkey on", async () => {
    expect(await look(await invite("viewer", "2020-01-01"), undefined, {})).toMatchObject({
      status: 404,
      sheet: expect.stringMatching(/^This invite link has expired An invite works once, within 7 days\. .* Sign in$/),
      ways: ["/auth/login"],
    });
  });

  it("wants a name, and says so in the reader's language", async () => {
    const path = await invite("viewer");
    const ask = async (address: string, body: object, headers = {}) => {
      const answer = await SELF.fetch(`${ORIGIN}${address}/options`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN, ...headers },
        body: JSON.stringify(body),
      });
      return { status: answer.status, ...((await answer.json()) as { error?: string; user?: { name: string } }) };
    };
    const says = "名前は1〜64文字で入れてください。";
    expect(await ask(path, { name: "  " }, JAPANESE)).toEqual({ status: 400, error: says });
    expect(await ask(path, { name: "x".repeat(65) }, JAPANESE)).toEqual({ status: 400, error: says });
    expect(await ask(path, {})).toEqual({ status: 400, error: "A name is 1 to 64 characters." });
    expect(await ask(path, { name: "  Mika \n Mori " })).toMatchObject({ status: 200, user: { name: "Mika Mori" } });
    expect(await ask("/invite/none", { name: "Mika" }, JAPANESE)).toEqual({
      status: 404,
      error: "この招待リンクは、もう使えません。新しいリンクを送ってもらってください。",
    });
  });
});

describe("signing out", () => {
  it("ends the session and leads back in", async () => {
    const { cookie, csrf } = await sessionCookie("viewer");
    const screen = await read(await browserPost("/auth/logout", cookie, { csrf }, ORIGIN, JAPANESE));
    expect(screen).toMatchObject({ status: 200, sheet: "ログアウトしました もう一度ログイン", ways: ["/auth/login"] });
    expect((await browserGet("/", cookie)).status).toBe(302);
    // The log says so without the id of the session, which is what the cookie held.
    const { results } = await env.DB.prepare("select * from audit_events where action = 'auth.logout'").all();
    expect(results).toHaveLength(1);
    expect(JSON.stringify(results)).not.toContain(cookie.split("=")[1]!);
  });

  it("says the same to whoever loads the screen anew, or comes back to it in a tab that the browser kept", async () => {
    const said = { status: 200, sheet: "ログアウトしました もう一度ログイン", ways: ["/auth/login"] };
    const { cookie, csrf } = await sessionCookie("viewer");
    await browserPost("/auth/logout", cookie, { csrf });
    // The browser sends the form once more, with the cookie that it has no more, or asks for the address.
    expect(await read(await browserPost("/auth/logout", "", { csrf }, ORIGIN, JAPANESE))).toMatchObject(said);
    expect(await read(await browserPost("/auth/logout", cookie, { csrf }, ORIGIN, JAPANESE))).toMatchObject(said);
    expect(await look("/auth/logout")).toMatchObject(said);
    expect(await look("/auth/logout", cookie)).toMatchObject(said);
  });

  it("is said to nobody whom another site led here: the browser keeps back there whether they are signed in", async () => {
    const { cookie, csrf } = await sessionCookie("viewer");
    const fromElsewhere = { ...JAPANESE, "sec-fetch-site": "cross-site", "sec-fetch-dest": "document" };
    for (const known of [undefined, cookie])
      expect(await look("/auth/logout", known, fromElsewhere)).toMatchObject({
        sheet: "開いています… 続ける",
        ways: ["/"],
      });
    const sent = await browserPost("/auth/logout", "", { csrf }, "https://elsewhere.example", JAPANESE);
    expect([sent.status, sent.headers.get("location")]).toEqual([302, "/auth/login?next=%2F"]);
    expect((await browserGet("/", cookie)).status).toBe(200);
  });

  it("is done by the form on our screen only: an address signs nobody out, and leads whoever is signed in home", async () => {
    const { cookie, csrf } = await sessionCookie("viewer");
    const asked = await browserGet("/auth/logout", cookie);
    expect([asked.status, asked.headers.get("location")]).toEqual([302, "/"]);
    expect((await browserPost("/auth/logout", cookie, { csrf: "wrong" })).status).toBe(403);
    expect((await browserPost("/auth/logout", cookie, { csrf }, "https://elsewhere.example")).status).toBe(403);
    expect((await browserGet("/", cookie)).status).toBe(200);
  });
});

describe("a computer that asks to be connected", () => {
  let owner: Awaited<ReturnType<typeof sessionCookie>>;
  beforeEach(async () => {
    owner = await sessionCookie("root");
  });

  /** Its code. */
  async function asks(name: string): Promise<string> {
    const answer = await SELF.fetch(`${ORIGIN}/api/v1/devices/pair`, {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.7" },
      body: JSON.stringify({ name, public_key: "a".repeat(43) }),
    });
    return ((await answer.json()) as { code: string }).code;
  }
  const decide = (code: string, decision: string) =>
    browserPost(`/pair/${code}`, owner.cookie, { csrf: owner.csrf, decision });

  it("is shown with its code, its name and where it is, and the owner decides", async () => {
    const code = await asks("studio <mac>");
    const screen = await look(`/pair/${code}`, owner.cookie);
    expect(screen).toMatchObject({ status: 200, buttons: ["断る", "つなぐ"] });
    expect(screen.sheet).toContain(
      `確かめてください。 ${code} パソコン studio &lt;mac&gt; 申し込み元 203.0.113.7 期限 `,
    );
    expect(screen.under).toBe("いま rolltop login を実行した覚えがなければ、断ってください。");

    const answer = await decide(code, "approve");
    expect([answer.status, answer.headers.get("location")]).toEqual([303, `/pair/${code}`]);
    expect(await look(`/pair/${code}`, owner.cookie)).toMatchObject({
      status: 200,
      buttons: [],
      sheet: "studio &lt;mac&gt;をつなぎました ターミナルに戻って続けてください。この画面は閉じてかまいません。 ホーム",
      ways: ["/"],
    });
  });

  it("stays out when the owner refuses, whatever is sent afterwards", async () => {
    const code = await asks("studio");
    await decide(code, "deny");
    await decide(code, "approve");
    expect((await look(`/pair/${code}`, owner.cookie, {})).sheet).toBe(
      "Refused studio can do nothing here. If that was a mistake, run rolltop login again. Home",
    );
  });

  it("can ask only for a while", async () => {
    const code = await asks("studio");
    await env.DB.prepare("update pairings set expires_at = '2020-01-01' where code = ?").bind(code).run();
    const says =
      "この申し込みは、もう使えません 申し込みの期限は10分です。もう一度 rolltop login を実行してください。 ホーム";
    expect(await look(`/pair/${code}`, owner.cookie)).toMatchObject({ status: 200, sheet: says });
    expect(await look("/pair/NONE-NONE", owner.cookie)).toMatchObject({ status: 404, sheet: says });
  });
});
