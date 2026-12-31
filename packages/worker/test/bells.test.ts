/** How an alarm rings: what a browser is sent, when, and which browsers there are. */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "@codesk/testing";
import { expireAccounts } from "../src/accounts/store.ts";
import { type BellRow, siteKey } from "../src/alarms/bells.ts";
import { authorization, encrypted, isPushService, type Notice } from "../src/alarms/push.ts";
import { ringAll, rings } from "../src/alarms/ring.ts";
import type { RingRow } from "../src/alarms/store.ts";
import { base64url, fromBase64url, sha256Hex, utf8 } from "../src/core/encoding.ts";
import { all, batch, run, sql } from "../src/core/sql.ts";
import worker, { EVERY_FEW_MINUTES } from "../src/index.ts";
import {
  browserGet,
  browserPost,
  createDevice,
  ORIGIN,
  sessionCookie,
  signedJson,
  type TestDevice,
} from "./support/helpers.ts";
import { createExecutionContext, env, SELF, waitOnExecutionContext } from "./support/runtime.ts";

type Session = Awaited<ReturnType<typeof sessionCookie>>;
let device: TestDevice;
let owner: Session;

// --- A push service, and the browsers that are told by it ---

const PUSH = "https://updates.push.services.mozilla.com/wpush/v2/";
/** What came, in the order in which it did, and what the service says to it. */
let sent: { to: string; headers: Headers; notice: Notice }[] = [];
let says = 201;
const browsers = new Map<string, { pair: CryptoKeyPair; auth: Uint8Array<ArrayBuffer>; p256dh: string }>();
const real = globalThis.fetch;

const derived = async (from: BufferSource, salt: BufferSource, info: BufferSource, bytes: number) => {
  const key = await crypto.subtle.importKey("raw", from, "HKDF", false, ["deriveBits"]);
  return crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8);
};
const together = (...parts: Uint8Array[]) => new Uint8Array(parts.flatMap((part) => [...part]));

/** What a browser does with a message (RFC 8291). */
async function read(body: Uint8Array<ArrayBuffer>, name: string): Promise<string> {
  const { pair, auth, p256dh } = browsers.get(name)!;
  const [salt, theirs, box] = [body.slice(0, 16), body.slice(21, 86), body.slice(86)];
  const their = await crypto.subtle.importKey("raw", theirs, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = await crypto.subtle.deriveBits({ name: "ECDH", public: their } as never, pair.privateKey, 256);
  const from = await derived(shared, auth, together(utf8("WebPush: info\0"), fromBase64url(p256dh), theirs), 32);
  const key = await derived(from, salt, utf8("Content-Encoding: aes128gcm\0"), 16);
  const iv = await derived(from, salt, utf8("Content-Encoding: nonce\0"), 12);
  const open = await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["decrypt"]);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, open, box));
  expect(plain.at(-1)).toBe(2);
  return new TextDecoder().decode(plain.slice(0, -1));
}

async function subscription(name: string) {
  const pair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ])) as CryptoKeyPair;
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const p256dh = base64url(new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer));
  browsers.set(name, { pair, auth, p256dh });
  return { endpoint: PUSH + name, keys: { p256dh, auth: base64url(auth) } };
}

const fromScript = (path: string, body: object, who = owner, more: Record<string, string> = {}) =>
  SELF.fetch(`${ORIGIN}${path}`, {
    method: "POST",
    redirect: "manual",
    headers: { cookie: who.cookie, origin: ORIGIN, "x-csrf": who.csrf, "content-type": "application/json", ...more },
    body: JSON.stringify(body),
  });
const letRing = async (name: string, who = owner, more = {}) => {
  await fromScript("/account/bells/key", {}, who);
  return fromScript("/account/bells", await subscription(name), who, more);
};
const bells = () => all<BellRow>(env.DB, sql`select * from bells order by created_at, id`);

beforeAll(async () => {
  [device, owner] = [await createDevice(), await sessionCookie("root")];
  await signedJson(device, "POST", "/api/v1/issues/trackers", { project: "Harbour", key: "HAR" });
  globalThis.fetch = async (address, what) => {
    const to = String(address);
    if (!to.startsWith(PUSH)) return real(address, what);
    const body = new Uint8Array(await new Response(what!.body).arrayBuffer());
    const name = to.slice(PUSH.length);
    if (says < 300)
      sent.push({ to: name, headers: new Headers(what!.headers), notice: JSON.parse(await read(body, name)) });
    return new Response(null, { status: says });
  };
});
afterAll(() => {
  globalThis.fetch = real;
});
beforeEach(async () => {
  [sent, says] = [[], 201];
  for (const table of ["alarms", "bells"]) await env.DB.prepare(`delete from ${table}`).run();
});

describe("what a browser is sent", () => {
  it("is written as the example of RFC 8291", async () => {
    const [x, y] = [
      fromBase64url("BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8"),
    ].flatMap((point) => [point.slice(1, 33), point.slice(33)]) as [Uint8Array, Uint8Array];
    const jwk = {
      kty: "EC",
      crv: "P-256",
      x: base64url(x),
      y: base64url(y),
    };
    const how = { name: "ECDH", namedCurve: "P-256" };
    const pair = {
      publicKey: await crypto.subtle.importKey("jwk", jwk, how, true, []),
      privateKey: await crypto.subtle.importKey(
        "jwk",
        { ...jwk, d: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw" },
        how,
        true,
        ["deriveBits"],
      ),
    };
    const box = await encrypted(
      "When I grow up, I want to be a watermelon",
      {
        p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
        auth: "BTBZMqHH6r4Tts7J_aSIgg",
      },
      fromBase64url("DGv6ra1nlYgDCS1FRnbzlw"),
      pair,
    );
    expect(base64url(box)).toBe(
      "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
    );
  });

  it("is signed with the key of the site, for that service and for half a day, and names no site", async () => {
    const key = await siteKey(env.DB, env);
    const now = Date.parse("2026-12-31T00:00:00Z");
    const [, token, k] = /^vapid t=([^,]+), k=(.+)$/.exec(await authorization(`${PUSH}one`, key, now))!;
    expect(k).toBe(key.publicKey);
    const [head, claims, signature] = token!.split(".") as [string, string, string];
    expect(JSON.parse(atob(claims))).toEqual({
      aud: "https://updates.push.services.mozilla.com",
      exp: now / 1000 + 12 * 3600,
      sub: "https://github.com/Keyhole-Koro/codesk",
    });
    const how = { name: "ECDSA", namedCurve: "P-256" };
    const theirs = await crypto.subtle.importKey("raw", fromBase64url(k!), how, false, ["verify"]);
    const said = utf8(`${head}.${claims}`);
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, theirs, fromBase64url(signature), said)).toBe(
      true,
    );
  });

  it("goes to the push services of the browsers alone", () => {
    for (const known of [
      "https://fcm.googleapis.com/fcm/send/x",
      "https://web.push.apple.com/x",
      "https://wns2-par02p.notify.windows.com/w/?token=x",
      `${PUSH}x`,
    ])
      expect(isPushService(known), known).toBe(true);
    for (const other of [
      "http://web.push.apple.com/x",
      "https://web.push.apple.com.example.com/x",
      "https://web.push.apple.com:8443/x",
      "https://example.com/web.push.apple.com",
      "https://localhost/x",
      "x",
    ])
      expect(isPushService(other), other).toBe(false);
  });
});

describe("a browser that rings", () => {
  it("is let ring by the owner in their account, is tried there, and stopped", async () => {
    expect(await (await browserGet("/account", owner.cookie)).text()).toContain("Nothing rings yet.");
    const { key } = (await (await fromScript("/account/bells/key", {})).json()) as { key: string };
    expect(fromBase64url(key)).toHaveLength(65);
    expect((await (await fromScript("/account/bells/key", {})).json()) as object).toEqual({ key });

    const phone =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Safari/604.1";
    const answer = await letRing("phone", owner, { "user-agent": phone, "accept-language": "ja" });
    const { next } = (await answer.json()) as { next: string };
    expect(await (await browserGet(next, owner.cookie)).text()).toContain("This browser rings from now on");
    expect((await letRing("phone")).status).toBe(200); // again, with other keys
    const [bell, ...others] = await bells();
    expect(others).toEqual([]);
    const screen = await (await browserGet("/account", owner.cookie)).text();
    expect(screen).toContain(`data-bell="${await sha256Hex(`${PUSH}phone`)}"`);
    expect(screen).not.toContain(PUSH); // whoever has that address could ring there

    const tried = await browserPost("/account/bells/try", owner.cookie, { csrf: owner.csrf });
    const after = tried.headers.get("location")!;
    expect(await (await browserGet(after, owner.cookie)).text()).toContain("Rang in 1 browser");
    expect(sent.map(({ to, notice }) => [to, notice.title, notice.url])).toEqual([
      ["phone", "This is how it rings", "/account#bells"],
    ]);

    await browserPost(`/account/bells/${bell!.id}/remove`, owner.cookie, { csrf: owner.csrf });
    expect(await bells()).toEqual([]);
    const none = await browserPost("/account/bells/try", owner.cookie, { csrf: owner.csrf });
    expect(await (await browserGet(none.headers.get("location")!, owner.cookie)).text()).toContain("None has rung.");
  });

  it("is the owner's, who came in with a passkey, and at a push service", async () => {
    const [viewer, looks] = [await sessionCookie("viewer"), await sessionCookie({ userId: owner.userId })];
    await run(env.DB, sql`update sessions set session_kind = 'device' where csrf = ${looks.csrf}`);
    expect((await letRing("other", viewer)).status).toBe(403);
    expect(await (await browserGet("/account", viewer.cookie)).text()).not.toContain('id="bells"');
    expect((await letRing("other", { ...owner, csrf: "x" })).status).toBe(403);
    expect((await letRing("other", looks)).status).toBe(302);
    const elsewhere = { ...(await subscription("x")), endpoint: "https://example.com/x" };
    expect((await fromScript("/account/bells", elsewhere)).status).toBe(400);
    const wrong = { endpoint: `${PUSH}x`, keys: { p256dh: "AAAA", auth: "AAAA" } };
    expect((await fromScript("/account/bells", wrong)).status).toBe(400);
    expect(await bells()).toEqual([]);
  });

  it("rings no more once somebody has signed out there, or in all the others from elsewhere", async () => {
    const [here, there] = [
      await sessionCookie({ userId: owner.userId }),
      await sessionCookie({ userId: owner.userId }),
    ];
    for (const [name, who] of [
      ["here", here],
      ["there", there],
      ["own", owner],
    ] as const)
      await letRing(name, who);
    const left = async () => (await bells()).map(({ endpoint }) => endpoint.slice(PUSH.length)).sort();
    await browserPost("/auth/logout", here.cookie, { csrf: here.csrf });
    expect(await left()).toEqual(["own", "there"]);
    await browserPost("/account/sessions/revoke-others", owner.cookie, { csrf: owner.csrf });
    expect(await left()).toEqual(["own"]);
    // A session that has only run out leaves its bell: a phone that nobody has used for a month is to ring as well.
    await batch(env.DB, expireAccounts(new Date(Date.now() + 2 * 864e5)));
    expect(await left()).toEqual(["own"]);
    owner = await sessionCookie({ userId: owner.userId });
  });

  it("is forgotten when its push service says that it is gone, and not when that fails", async () => {
    await letRing("phone");
    says = 500;
    await browserPost("/account/bells/try", owner.cookie, { csrf: owner.csrf });
    expect(await bells()).toHaveLength(1);
    says = 410;
    await browserPost("/account/bells/try", owner.cookie, { csrf: owner.csrf });
    expect(await bells()).toEqual([]);
  });

  it("begins anew when the site has another secret, for its key can be read no more", async () => {
    const before = await siteKey(env.DB, env);
    await letRing("phone");
    const after = await siteKey(env.DB, {
      ...env,
      SESSION_SECRET: "another secret of this site, as long as it has to be",
    });
    expect(after.publicKey).not.toBe(before.publicKey);
    expect(await bells()).toEqual([]);
    await run(env.DB, sql`delete from bell_key`);
  });
});

describe("when an alarm rings", () => {
  const tokyo = 540;
  const at = (time: string) => Date.parse(`2026-12-${time}:00+09:00`);
  const iso = (time: string) => new Date(at(time)).toISOString();
  const alarm = (more: Partial<RingRow>): RingRow => ({
    issue_id: "1",
    key: "HAR-1",
    title: "The pier sinks",
    project: "Harbour",
    since: iso("30T09:00"),
    newest: iso("30T09:00"),
    waits: 1,
    asks: null,
    told: null,
    rang_at: null,
    times: 0,
    seen_at: null,
    quiet_until: null,
    ...more,
  });
  const when = (more: Partial<RingRow>, now: string) => rings(alarm(more), { now: at(now), ahead: tokyo });
  const rang = { told: iso("30T09:00"), rang_at: iso("30T09:01"), times: 1 };

  it("is at once for what is new, by night too, and in a moment when it only was found", () => {
    expect(when({}, "30T09:00")).toBe("new");
    expect(when({ newest: iso("30T03:00") }, "30T03:01")).toBe("new");
    expect(when({ waits: 0 }, "30T09:00")).toBeUndefined();
    expect(when({ waits: 0 }, "30T09:01")).toBe("new");
    expect(when({ ...rang, newest: iso("30T10:00") }, "30T10:01")).toBe("new");
  });

  it("is once more after three hours by day, if nobody has looked, and then each morning", () => {
    expect(when(rang, "30T12:00")).toBeUndefined();
    expect(when(rang, "30T12:01")).toBe("again");
    expect(when({ ...rang, seen_at: iso("30T09:30") }, "30T12:01")).toBeUndefined();
    expect(when({ ...rang, times: 2, rang_at: iso("30T12:01") }, "30T18:00")).toBeUndefined();
    expect(when({ ...rang, times: 2, rang_at: iso("30T12:01") }, "31T07:59")).toBeUndefined();
    // Whoever has looked and done nothing is reminded in the morning.
    expect(when({ ...rang, seen_at: iso("30T09:30") }, "31T08:00")).toBe("again");
  });

  it("is not by night for the same thing, nor right after it rang, nor when it only goes on", () => {
    const evening = { ...rang, told: iso("30T20:00"), newest: iso("30T20:00"), rang_at: iso("30T20:00") };
    for (const now of ["30T23:00", "31T03:00", "31T07:59"]) expect(when(evening, now), now).toBeUndefined();
    expect(when(evening, "31T08:00")).toBe("again");
    expect(when({ ...evening, rang_at: iso("31T07:00") }, "31T08:00")).toBeUndefined();
    expect(when({ ...evening, rang_at: iso("31T07:00") }, "31T10:00")).toBe("again");
    expect(when({ ...rang, waits: 0 }, "31T08:00")).toBeUndefined();
  });

  it("is not before the time until which the owner wants to hear nothing", () => {
    const hushed = { ...rang, quiet_until: iso("31T08:00") };
    expect(when(hushed, "30T15:00")).toBeUndefined();
    expect(when({ ...hushed, newest: iso("30T15:00") }, "30T15:01")).toBeUndefined();
    expect(when(hushed, "31T08:00")).toBe("again");
  });
});

describe("the alarms of the site", () => {
  const make = async (title: string) => {
    const res = await signedJson(device, "POST", "/api/v1/issues", { project: "Harbour", title });
    const { issue } = (await res.json()) as { issue: { key: string } };
    await browserPost(`/issues/${issue.key}`, owner.cookie, { csrf: owner.csrf, priority: "urgent" });
    return issue.key;
  };
  const ask = (key: string, body: string) =>
    signedJson(device, "POST", `/api/v1/issues/${key}/comments`, { body, ask: true });
  const MINUTE = 60_000;

  it("ring when they wait for the owner, and once for what has rung", async () => {
    await letRing("desk");
    await letRing("phone", owner, { "accept-language": "ja" });
    const key = await make("The pier sinks");
    await ringAll(env, Date.now() + 2 * MINUTE);
    expect(sent).toEqual([]); // the owner made it one: they know

    await ask(key, "**Pump** it out?\n\nOr let it go.");
    says = 500;
    await ringAll(env); // nobody has heard it
    says = 201;
    await ringAll(env);
    await ringAll(env, Date.now() + MINUTE);
    expect(sent.map(({ to }) => to).sort()).toEqual(["desk", "phone"]);
    const [toDesk, toPhone] = ["desk", "phone"].map((to) => sent.find((one) => one.to === to)!);
    expect(toDesk!.notice).toEqual({
      title: "Urgent: your turn",
      body: "Harbour: The pier sinks\nPump it out?",
      url: `/issues/${key}`,
      tag: key,
    });
    expect(toPhone!.notice.title).toBe("緊急：あなたの番です");
    expect(toDesk!.headers.get("urgency")).toBe("high");

    // Another question is news again.
    await ask(key, "And the boats?");
    await ringAll(env, Date.now() + MINUTE);
    expect(sent).toHaveLength(4);
  });

  it("say at home that nothing rings, or let the owner have silence until the morning", async () => {
    const key = await make("The mast has a crack");
    await ask(key, "Sail home?");
    const home = async () => (await browserGet("/", owner.cookie)).text();
    expect(await home()).toContain("No phone and no computer of yours rings for this.");
    await letRing("phone");
    expect(await home()).not.toContain("No phone and no computer");
    expect(await home()).toContain("Do not ring until 8:00");

    await browserPost(`/alarms/${key}/hush`, owner.cookie, { csrf: owner.csrf });
    expect(await home()).toContain("It does not ring until 8:00.");
    await ringAll(env);
    expect(sent).toEqual([]);

    await browserPost(`/issues/${key}`, owner.cookie, { csrf: owner.csrf, priority: "high" });
    const over = await browserPost(`/alarms/${key}/hush`, owner.cookie, { csrf: owner.csrf });
    expect(over.status).toBe(404);
  });

  it("do not ring once more for what the owner has seen since", async () => {
    await letRing("phone");
    for (const at of ["/", ""]) {
      const key = await make(`The rudder ${at}`);
      await ask(key, "Steer with an oar?");
      await ringAll(env);
      const seen = () => all<{ seen_at: string | null }>(env.DB, sql`select seen_at from alarms`);
      await browserGet("/search", owner.cookie);
      expect(await seen()).toEqual([{ seen_at: null }]);
      await browserGet(at || `/issues/${key}`, owner.cookie);
      expect((await seen())[0]!.seen_at).not.toBeNull();
      await run(env.DB, sql`delete from alarms`);
    }
  });

  it("are looked at every few minutes, and the cleanup has its own time", async () => {
    const file = readFileSync("packages/worker/wrangler.toml", "utf8");
    const crons = JSON.parse(/^crons = (.*)$/m.exec(file)![1]!) as string[];
    expect(crons).toHaveLength(2);
    expect(crons).toContain(EVERY_FEW_MINUTES);

    await letRing("phone");
    await ask(await make("The anchor drags"), "Another one?");
    for (const cron of crons) {
      const ctx = createExecutionContext();
      sent = [];
      await worker.scheduled({ cron, scheduledTime: Date.now(), noRetry: () => {} }, env, ctx);
      await waitOnExecutionContext(ctx);
      expect(sent, cron).toHaveLength(cron === EVERY_FEW_MINUTES ? 1 : 0);
    }
  });
});

describe("the site on the home screen of a phone", () => {
  it("has a name, a picture and its script, which anybody may have", async () => {
    const page = await (await browserGet("/", owner.cookie)).text();
    expect(page).toContain('<link rel="manifest" href="/manifest.webmanifest">');
    const manifest = await SELF.fetch(`${ORIGIN}/manifest.webmanifest`);
    expect(manifest.headers.get("content-type")).toContain("application/manifest+json");
    const { icons, display } = (await manifest.json()) as { icons: { src: string; sizes: string }[]; display: string };
    expect(display).toBe("standalone");
    const picture = /<link rel="apple-touch-icon" href="([^"]+)">/.exec(page)![1]!;
    for (const { src, sizes } of [...icons, { src: picture, sizes: "180x180" }]) {
      const bytes = new DataView(await (await SELF.fetch(ORIGIN + src)).arrayBuffer());
      expect(`${bytes.getUint32(16)}x${bytes.getUint32(20)}`, src).toBe(sizes);
    }
    const script = await SELF.fetch(`${ORIGIN}/sw.js`);
    expect(script.headers.get("content-type")).toContain("text/javascript");
    expect(script.headers.get("cache-control")).toBe("no-cache");
    expect(await script.text()).toContain("showNotification");
  });
});
