// Who may see what: projects of members only, pages with restrictions, and links for people without an account.

import { createHmac } from "node:crypto";
import { clock } from "../fixed.mjs";
import { SECRETS } from "../notes.mjs";
import { DAY, MINUTE, PUBLIC, tokenIn } from "../site.mjs";

const html = (title) => ({ "index.html": `<title>${title}</title><h1>${title}</h1>`, "tides.pdf": "%PDF-1.4\n" });

export default async function access(open) {
  const site = open(PUBLIC);
  const { nobody, alex, sam, robin, laptop, reader } = await site.everybody();
  const everybody = [nobody, alex, sam, robin, reader];
  const id = {};
  for (const [name, more] of [
    ["harbor", { project: "Harbor", labels: ["home"] }],
    ["crane", { project: "Harbor", labels: ["plan"] }],
    ["hook", { project: "Harbor", under: "crane", labels: ["plan"] }],
    ["ferry", { project: "Harbor", labels: ["plan"] }],
    ["lantern", { project: "Lantern", labels: ["plan"] }],
    ["oil", { project: "Lantern", under: "lantern" }],
    ["notes", {}],
  ])
    id[name] = await laptop.publish(name, html(name), {
      text: `about the ${name}`,
      project: more.project,
      labels: more.labels,
      parent: id[more.under],
      links: Object.values(id),
    });
  const lists = [
    "/",
    "/?all=1",
    "/?project=Harbor",
    "/?project=Lantern",
    "/?project=Lantern&label=plan",
    "/?label=plan",
    "/search?q=about",
    "/activity",
    "/notifications",
  ];
  const pages = Object.values(id).map((it) => `/a/${it}`);

  // Projects: what they say of themselves, and their members.
  await site.read(everybody, ["/projects/Harbor", "/projects/Nowhere", "/projects/%00"]);
  await alex.post("/projects/Lantern", { description: "  Everything that gives <light> ", access: "members" });
  await alex.post("/projects/Nowhere", { access: "members" });
  await alex.post("/projects/Lantern/members", { user: sam.id, role: "viewer" });
  await alex.post("/projects/Lantern/members", { user: robin.id, role: "nothing" });
  await alex.post("/projects/Lantern/members", { user: alex.id, role: "editor" });
  await alex.post("/projects/Lantern/members", { user: "nobody" });
  await alex.post("/projects/Lantern/members/remove", { user: robin.id });
  await alex.get("/projects/Lantern");
  await alex.post("/projects/Harbor/members", { user: sam.id, role: "viewer" });
  await alex.get("/projects/Harbor");
  await alex.post("/projects/Harbor/members/remove", { user: sam.id });
  await site.read(everybody, [...lists, ...pages]);
  await alex.post("/projects/Lantern/members", { user: sam.id, role: "editor" });
  await site.read([sam], [`/a/${id.oil}`, `/a/${id.oil}/edit`, "/?project=Lantern"]);

  // Pages that only some may change, or see.
  const restrict = (who, page, restriction) => who.post(`/a/${id[page]}/access`, { restriction });
  const allow = (who, page, user, can) => who.post(`/a/${id[page]}/access/people`, { user, can });
  await restrict(alex, "crane", "view");
  await restrict(alex, "ferry", "view");
  await allow(alex, "ferry", sam.id, "view");
  await restrict(robin, "harbor", "edit");
  await allow(robin, "harbor", sam.id, "edit");
  await allow(robin, "harbor", "nobody", "view");
  await allow(alex, "lantern", robin.id, "view");
  await restrict(sam, "ferry", "");
  await robin.post(`/a/${id.harbor}/access/remove`, { user: robin.id });
  await robin.post(`/a/${id.harbor}/access/remove`, {});
  await alex.post(`/a/${id.harbor}/access/remove`, { user: sam.id });
  await allow(alex, "harbor", sam.id, "edit");
  await site.read(everybody, [...lists, ...pages]);
  await site.read(
    [alex, sam, robin],
    [`/a/${id.harbor}?access=1`, `/a/${id.ferry}?access=1`, `/a/${id.hook}?access=1`, `/a/${id.crane}?access=1`],
  );
  for (const what of ["/v/1", "/token", "/open", "/text", "/diff", "/state", "/file?path=tides.pdf", "/edit"])
    await site.read([sam, robin], [`/a/${id.hook}${what}`, `/a/${id.ferry}${what}`]);
  await sam.call("POST", `/a/${id.hook}/lease`, {});
  await sam.call("POST", `/a/${id.hook}/seen`, {});
  await sam.post(`/a/${id.hook}/comments`, { body: "Hello?" });
  await sam.post("/watch", { page: id.hook });
  await sam.post("/watch", { project: "Lantern" });
  await robin.post("/watch", { project: "Lantern" });
  await robin.post(`/a/${id.ferry}/comments`, { body: "Hello?" });
  await alex.post(`/a/${id.ferry}/comments`, {
    body: "Hello @Sam Lee and @Robin Fox",
    mentions: `${sam.id},${robin.id}`,
  });
  await site.read([sam, robin], ["/notifications", "/activity"]);
  // A page that is opened to all again, and one whose restriction goes on below it when it is deleted.
  await restrict(alex, "ferry", "");
  await site.read([sam, robin], [`/a/${id.ferry}`, "/?project=Harbor"]);
  await laptop.send("DELETE", `/api/v1/artifacts/${id.crane}`);
  await site.read([alex, sam, robin], [`/a/${id.hook}`, "/?project=Harbor"]);
  await alex.post(`/settings/trash/${id.crane}/restore`, {});

  // Below a page that is deleted, everybody may do the lesser of what they could do before.
  for (const [name, restriction, under, people] of [
    ["gate", "view", undefined, { sam: "view", robin: "edit" }],
    ["key", "edit", "gate", { sam: "edit", robin: "edit" }],
    ["lock", "view", "gate", { robin: "view" }],
    ["bolt", "", "gate", {}],
  ]) {
    id[name] = await laptop.publish(name, html(name), { project: "Harbor", parent: id[under] });
    if (restriction) await restrict(alex, name, restriction);
    for (const [person, can] of Object.entries(people)) await allow(alex, name, { sam, robin }[person].id, can);
  }
  await laptop.send("DELETE", `/api/v1/artifacts/${id.gate}`);
  for (const name of ["key", "lock", "bolt"]) {
    await alex.get(`/a/${id[name]}?access=1`);
    await site.read([sam, robin], [`/a/${id[name]}`, `/a/${id[name]}/edit`]);
  }

  // An editor arranges the pages of a project, and nobody else's.
  await robin.post(`/a/${id.ferry}/labels`, { add: "tide" });
  await robin.post(`/a/${id.ferry}/labels/remove`, { label: "plan" });
  await robin.post(`/a/${id.ferry}/parent`, { parent: id.harbor });
  await robin.post(`/a/${id.ferry}/parent`, { parent: id.hook });
  await robin.post(`/a/${id.ferry}/order`, { dir: "down" });
  await robin.post(`/a/${id.oil}/order`, { dir: "down" });
  await robin.get("/?project=Harbor");

  // A link for anybody. Links that people have must open in every version, so this one is made here, as share.ts does.
  await alex.post(`/a/${id.notes}/share`, {});
  const { share_nonce: nonce } = await site.env.DB.prepare("select share_nonce from artifacts where id = ?")
    .bind(id.notes)
    .first();
  const key = createHmac("sha256", SECRETS.CONTENT_TOKEN_SECRET)
    .update(`share-link\0${id.notes}\0${nonce}`)
    .digest("base64url");
  const link = `/s/${id.notes}/${key}`;
  await alex.get(`/a/${id.notes}?share=1`);
  const shared = tokenIn(await nobody.get(link));
  const loose = tokenIn(await nobody.get(`${link}/token`));
  await nobody.get(`${link}/open`);
  const frame = (token, path) => site.ask("The frame of the link", "GET", `/c/${token}/${path}`);
  for (const path of [
    "",
    "!artifact/nav.js",
    "!artifact/source.html",
    "!artifact/raw/index.html",
    "!artifact/pdf.html",
    "tides.pdf",
  ])
    await frame(shared, path);
  const lease = (body, headers = { "content-type": "application/json" }) =>
    site.ask("Nobody", "POST", `${link}/lease`, { headers, body });
  await lease(JSON.stringify({ token: shared }));
  await lease(JSON.stringify({ token: loose }));
  await lease("{");
  clock.now += 11 * MINUTE;
  await frame(shared, "");
  for (const path of ["/open", "/token", ""]) await nobody.get(`/s/${id.notes}/nothing${path}`);
  await nobody.get(`/s/${id.notes}/***`);
  await frame(`${shared.split(".")[0]}.***`, "");
  await site.ask("Nobody", "POST", `/s/${id.notes}/nothing/lease`, { body: "{}" });
  await nobody.get(`/s/${id.harbor}/${key}`);
  await alex.get("/");
  clock.now += 20 * DAY;
  await alex.post(`/a/${id.notes}/share`, {}); // longer
  clock.now += 20 * DAY;
  await alex.signIn();
  await nobody.get(link);
  await laptop.publish("notes", html("notes, again"), { id: id.notes });
  await nobody.get(link);
  await alex.post(`/a/${id.notes}/share/reset`, {});
  await nobody.get(link);
  const next = `/s/${id.notes}/${/\/s\/\w+\/([\w-]+)/.exec((await alex.get(`/a/${id.notes}?share=1`)).text)?.[1]}`;
  const again = tokenIn(await nobody.get(next));
  await alex.post(`/a/${id.notes}/share/off`, {});
  await frame(again, "");
  await nobody.get(next);
  await alex.post(`/a/${id.notes}/share`, {});
  const last = `/s/${id.notes}/${/\/s\/\w+\/([\w-]+)/.exec((await alex.get(`/a/${id.notes}?share=1`)).text)?.[1]}`;
  clock.now += 30 * DAY - 10 * MINUTE;
  await alex.signIn();
  await alex.get(`/a/${id.notes}?share=1`);
  clock.now += DAY;
  for (const path of ["", "/open", "/token"]) await nobody.get(`${last}${path}`);
  await alex.signIn();
  await alex.get(`/a/${id.notes}?share=1`);
  await alex.post("/a/0123456789abcdef/share", {});

  await sam.signIn();
  await robin.signIn();
  await site.refuse(
    alex,
    [sam, robin, reader],
    [
      [`/a/${id.harbor}/access`, { restriction: "view" }],
      [`/a/${id.hook}/access/people`, { user: sam.id, can: "edit" }],
      [`/a/${id.hook}/access/remove`, { user: sam.id }],
      [`/a/${id.notes}/share`, {}],
      [`/a/${id.notes}/share/reset`, {}],
      [`/a/${id.notes}/share/off`, {}],
      ["/projects/Lantern", { access: "everyone" }],
      ["/projects/Lantern/members", { user: sam.id, role: "editor" }],
      ["/projects/Lantern/members/remove", { user: sam.id }],
    ],
  );
  await site.noteTables("at the end");
}
