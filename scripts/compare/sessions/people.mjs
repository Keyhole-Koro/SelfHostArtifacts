// Who is let in: invites, passkeys, sign-in links and computers, and the pages about them.

import { clock } from "../fixed.mjs";
import { Browser, Computer, DAY, MINUTE, PUBLIC, tokenIn } from "../site.mjs";

const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 20_0 like Mac OS X) Version/20.0 Mobile/15E148 Safari/604.1";
const LINUX = "Mozilla/5.0 (X11; Linux x86_64)";

export default async function people(open) {
  const site = open(PUBLIC);
  const { nobody } = site;

  // A site that has just been deployed.
  for (const name of ["passkey", "secret", "ui", "issues", "paper", "paper-pip"])
    await nobody.get(`/assets/${name}.js`);
  for (const path of [
    "/health",
    "/auth/login",
    "/auth/login?next=/settings",
    "/auth/login?next=//example.org",
    "/auth/login?next=//[",
    "/",
    "/nothing",
  ])
    await nobody.get(path);
  for (const path of ["https://other.example.com/", "/api/v1/nothing", "/invite/nothing", "/auth/link/nothing"])
    await nobody.get(path);
  await nobody.call("POST", "/invite/nothing/options", { name: "Nobody" });
  await nobody.call("POST", "/invite/nothing/verify", {});

  // The owner comes in, leaves, and comes back.
  const alex = await site.owner("Alex Kim");
  await alex.get("/settings");
  await alex.post("/auth/logout", {});
  await alex.get("/settings");
  await alex.signIn({ next: "/settings?a=b#people" });
  await alex.call("POST", "/auth/passkey/login/options", {}, { origin: "https://example.org" });
  await alex.call("POST", "/auth/passkey/login/verify", {}, { origin: "https://example.org" });
  await alex.call("POST", "/auth/passkey/login/verify", {});
  await alex.signIn({ after: 6 * MINUTE });
  await alex.signIn({ at: "https://example.org" });
  await alex.signIn();

  // Others are invited.
  const sam = await site.viewer("Sam Lee", alex);
  await sam.get("/settings");
  const robin = await site.viewer("Robin Fox", alex);
  await alex.get("/settings/people");
  const link = await invited(alex);
  const late = new Browser(site, "Too late");
  await late.call("POST", `${link}/options`, { name: "  " });
  await late.call("POST", `${link}/options`, { name: "x".repeat(65) });
  await late.call("POST", `${link}/options`, { name: "Late" }, { origin: "https://example.org" });
  await late.call("POST", `${link}/verify`, {});
  await late.call("POST", `${link}/options`, { name: "Late" });
  await late.call("POST", `${link}/verify`, { response: { id: "x" } });
  clock.now += 8 * DAY;
  await late.join(link);
  await alex.signIn();
  await invited(alex);
  await invited(alex);
  const list = await alex.get("/settings/people");
  await alex.post("/settings/invites/revoke", {}); // up to 1.0 one button cancelled all that nobody had used
  // Since then each has its own. The first one is cancelled once more, when it is gone.
  const each = [...list.text.matchAll(/action="(\/settings\/invites\/\w+\/revoke)"/g)].map(([, action]) => action);
  for (const cancel of [...each, ...each.slice(0, 1)]) await alex.also(cancel, {});
  await alex.also("/settings/invites"); // where a link was shown that nobody can use any more

  // An account: its name, its passkeys, its browsers.
  await sam.signIn();
  await sam.post("/account/name", { name: "  Sam   Lee-Park " });
  await sam.post("/account/name", { name: " " });
  await sam.post("/account/passkeys/nothing/remove", {});
  const phone = new Browser(site, "Sam's phone");
  await phone.get(linkIn(await sam.made("/account/phone-link")), { "user-agent": PHONE });
  await sam.also("/account/phone-link"); // where the code was that the phone has read
  await phone.get("/account");
  await phone.addPasskey(PHONE);
  await phone.call("POST", "/account/passkeys/verify", {});
  const agents = [
    "Mozilla/5.0 (Linux; Android 18)",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    "Mozilla/5.0 (Windows NT 10.0)",
    `${LINUX} Chrome/150.0.0.0 Safari/537.36`,
    `${LINUX} Chrome/150.0.0.0 Safari/537.36 Edg/150.0.0.0`,
    `${LINUX} Gecko/20100101 Firefox/150.0`,
    "curl/8",
  ];
  for (const agent of agents) await phone.addPasskey(agent);
  await phone.addPasskey(PHONE, { transports: undefined });
  await phone.addPasskey(PHONE, { known: false });
  await phone.addPasskey(PHONE, { attestationObject: "nothing" });
  await sam.get("/account");
  await sam.post(`/account/passkeys/${sam.passkey.id}/remove`, {});
  await phone.get("/account");
  await sam.signIn({ passkey: phone.passkey, known: false });
  await sam.signIn({ passkey: phone.passkey });
  await sam.signIn(); // the passkey that was removed
  await robin.signIn();
  const tablet = new Browser(site, "Robin's tablet");
  const old = linkIn(await robin.made("/account/phone-link"));
  await tablet.get(linkIn(await robin.made("/account/phone-link")));
  await robin.post("/account/sessions/revoke-others", {});
  await tablet.get("/account");
  clock.now += 3 * MINUTE;
  await tablet.get(old);

  // Computers that ask to publish: one is let in, one is not, one waits too long, and one asks too often.
  const laptop = await site.computer("work-laptop", alex);
  await alex.get("/settings/devices");
  const other = new Computer(site, "other-laptop");
  const ask = async (computer, from) => {
    const { headers, body } = computer.introduction();
    return (await site.ask(computer.name, "POST", "/api/v1/devices/pair", { headers: { ...headers, ...from }, body }))
      .json?.code;
  };
  const denied = await ask(other, { "cf-connecting-ip": "203.0.113.7" });
  await alex.get(`/pair/${denied}`);
  await alex.post(`/pair/${denied}`, { decision: "deny" });
  for (const code of [denied, denied.toLowerCase(), "AAAA-AAAA"]) {
    await site.ask(other.name, "GET", `/api/v1/devices/pair/${code}`);
    await alex.get(`/pair/${code}`);
    await alex.post(`/pair/${code}`, { decision: "approve" });
  }
  const twice = await ask(other, {});
  await alex.get(`/pair/${twice}`);
  await alex.post(`/pair/${twice}`, { decision: "approve" });
  await alex.get(`/pair/${twice}`);
  await alex.post(`/pair/${twice}`, { decision: "deny" });
  const slow = await ask(other, {});
  await site.ask(other.name, "GET", `/api/v1/devices/pair/${slow}`);
  clock.now += 11 * MINUTE;
  await site.ask(other.name, "GET", `/api/v1/devices/pair/${slow}`);
  await alex.get(`/pair/${slow}`);
  // Of one address only three may wait, and only five may ask in a minute.
  for (let n = 1; n <= 10; n++) {
    await ask(other, { "cf-connecting-ip": "203.0.113.8" });
    if (n === 4) clock.now = Math.floor(clock.now / MINUTE + 1) * MINUTE;
  }
  for (const body of [
    "{",
    "{}",
    JSON.stringify({ name: "x", public_key: "short" }),
    JSON.stringify({ name: " ", public_key: "A".repeat(43) }),
  ])
    await site.ask("Somebody", "POST", "/api/v1/devices/pair", {
      headers: { "content-type": "application/json" },
      body,
    });

  // What a computer opens is only for looking.
  const opened = await laptop.send("POST", "/api/v1/login-links", { next: "/settings" });
  const reader = new Browser(site, "Opened by work-laptop");
  await reader.get(pathOf(opened.json?.url));
  await reader.get(pathOf(opened.json?.url));
  await reader.get("/");
  for (const path of ["/account", "/settings", `/pair/${slow}`]) await reader.get(path);
  await laptop.send("POST", "/api/v1/login-links", { next: "https://example.org/" });
  await laptop.send("POST", "/api/v1/login-links", { next: 5 });
  await laptop.send("POST", "/api/v1/login-links", {});

  await site.refuse(
    alex,
    [sam, reader],
    [
      ["POST", "/account/passkeys/options", {}],
      ["POST", "/account/passkeys/verify", {}],
      ["/account/phone-link", {}],
      ["/account/name", { name: "Somebody else" }],
      ["/account/passkeys/nothing/remove", {}],
      ["/account/sessions/revoke-others", {}],
      ["/settings/invites", {}],
      ["/settings/invites/revoke", {}],
      ["/settings/users/nobody/remove", {}],
      ["/settings/devices/nothing/revoke", {}],
      ["/settings/secrets/nothing/delete", {}],
      ["/settings/connect/nothing/revoke", {}],
      ["/settings/trash/pages/nothing/restore", {}],
      ["POST", "/settings/search/index", {}],
      ["/pair/AAAA-AAAA", { decision: "approve" }],
      ["/auth/logout", {}],
    ],
  );

  // The owner takes away what was given. A page that Robin still has open shows its text, but nothing about others.
  await alex.post("/projects/Harbor/members", { user: robin.id, role: "viewer" });
  const notes = await laptop.publish("Notes", { "index.md": "# Notes\n\n{{recent}}\n" }, { project: "Harbor" });
  const frame = tokenIn(await robin.get(`/a/${notes}/token`));
  const ids = (page) => [...page.text.matchAll(/\/settings\/(?:users|devices)\/\w+\/\w+/g)].map(([path]) => path);
  const people = ids(await alex.get("/settings/people"));
  const devices = ids(await alex.get("/settings/devices"));
  await alex.post(`/settings/users/${alex.id}/remove`, {});
  await alex.post("/settings/devices/nothing/revoke", {});
  for (const path of [...people, ...devices, ...people.slice(0, 1)]) await alex.post(path, {});
  await robin.get("/");
  await site.ask("Robin's frame", "GET", `/c/${frame}/!artifact/macros.json`);
  await laptop.get("/api/v1/artifacts");
  await alex.get("/settings/log");
  await site.noteTables("at the end");

  // A site from before there were accounts: its first computer makes the owner. No other can.
  const early = open(PUBLIC);
  for (const name of ["first-laptop", "second-laptop"]) {
    const computer = new Computer(early, name);
    computer.id = name;
    const { public_key } = JSON.parse(computer.introduction().body);
    await early.env.DB.prepare("insert into devices (id, name, public_key, created_at) values (?, ?, ?, ?)")
      .bind(name, name, public_key, new Date(clock.now).toISOString())
      .run();
    const page = await computer.publish("Early", { "index.html": "<p>Early</p>" });
    const { json } = await computer.send("POST", "/api/v1/login-links", { next: `/a/${page}` });
    if (json?.url) {
      const reader = new Browser(early, `Opened by ${name}`);
      await reader.get(pathOf(json.url));
      await early.read([reader], [`/a/${page}`, "/pages"]);
    }
    await computer.get("/api/v1/artifacts");
  }
  await early.noteTables("of a site from before there were accounts");

  // The site on one's own computer, where `wrangler dev` signs everybody in as the owner.
  const local = open();
  const dev = new Browser(local, "A developer");
  await dev.get("/auth/login?next=/settings");
  await dev.get("/settings");
  await dev.get("/auth/login");
  await local.noteTables("of a developer's site");

  // And settings written in another way or left out, and those that a deployment must not have.
  for (const vars of [
    { APP_HOST: "Pages.Example.com", DEV_LOGIN: "", KEEP_VERSIONS: "", TRASH_DAYS: "" },
    { APP_HOST: "" },
    { APP_HOST: "pages.example.com", DEV_LOGIN: "true" },
    { SESSION_SECRET: "" },
    { CONTENT_TOKEN_SECRET: "" },
    { KEEP_VERSIONS: "some" },
    { TRASH_DAYS: "-1" },
  ]) {
    const wrong = open({ vars });
    await wrong.ask(`With ${JSON.stringify(vars)}`, "GET", "/health");
    await wrong.ask(`With ${JSON.stringify(vars)}`, "GET", "/api/v1/artifacts");
  }
}

const invited = async (owner) => /\/invite\/[\w-]+/.exec((await owner.made("/settings/invites")).text)?.[0];
const linkIn = (page) => /\/auth\/link\/[\w-]+/.exec(page.text)?.[0];
const pathOf = (url) => url && new URL(url).pathname;
