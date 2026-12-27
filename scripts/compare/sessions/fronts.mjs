// What stands on the screen of a project: an agent reads it and changes it, and the owner says what they think of that.

import { Terminal } from "../commands.mjs";
import { PUBLIC } from "../site.mjs";

export default async function fronts(open, version) {
  const site = open(PUBLIC);
  const { alex, sam, laptop, nobody, reader } = await site.everybody();
  const at = new Terminal(site, version, "new-laptop");
  await at.pair(alex);
  at.repository("harbor");
  const api = (path, body) =>
    body ? laptop.send("POST", `/api/v1/fronts${path}`, body) : laptop.get(`/api/v1/fronts${path}`);

  // Of a project that has nothing, of one with an issue, and of none.
  await api("?project=Harbor");
  await laptop.send("POST", "/api/v1/issues", {
    project: "Harbor",
    key: "HAR",
    title: "Paint the crane",
    labels: ["Gear"],
  });
  await laptop.publish("Tides", { "index.html": "<h1>Tides</h1>" }, { project: "Harbor" });
  for (const path of ["?project=Harbor", "?project=Harbor&guide=1", "", "?project=Nowhere"]) await api(path);

  // The owner wishes for something, and an agent does it. Then it has an idea of its own, and a larger one.
  await alex.get("/p/Harbor?panel=ask");
  await alex.post("/p/Harbor/front/wishes", { text: "Show the gear on top" });
  const gear = { id: "gear", show: "list", title: "Gear", of: "issues", where: { label: "Gear" } };
  await api("", {
    project: "Harbor",
    base: 0,
    wish: 1,
    what: "The gear is on top",
    steps: [{ put: gear, in: "centre" }],
  });
  const links = { id: "links", show: "facts", items: [{ label: "Weather", link: "https://weather.example.com/" }] };
  await api("", {
    project: "Harbor",
    base: 1,
    asked: "Link the weather",
    what: "A link",
    steps: [{ put: links, in: "right" }],
  });
  await api("", { project: "Harbor", base: 0, what: "Late", why: "It helps", steps: [{ fold: ["left"] }] });
  for (const wrong of [
    {},
    { project: "Harbor", base: 1, what: "x" },
    { project: "Harbor", base: 1, what: "x", why: "x", steps: [{}] },
  ])
    await api("", wrong);
  await site.read([alex, sam, reader, nobody], ["/p/Harbor", "/p/Harbor?panel=ask", "/p/Harbor?panel=past", "/"]);
  for (const [n, what] of [
    [2, "accept"],
    [1, "undo"],
    [9, "undo"],
  ])
    await alex.post(`/p/Harbor/front/changes/${n}/${what}`, {});
  await alex.post("/p/Harbor/front/standard", { to: "read" });
  await site.read([alex], ["/p/Harbor", "/p/Harbor?panel=past"]);

  // The same with the command, and with the tools of an agent.
  await at.runAll(`
    front read
    front read --guide
    front read --json
    front change --base 0 --what Late
    front change --base 0 --what Late --why "It helps" --steps -
  `);
  const agent = await at.mcp();
  await agent.call("front_read", { project: "Harbor" });
  await agent.call("front_change", { project: "Harbor", base: 0, what: "Late", why: "It helps" });
  await agent.close();

  await site.refuse(
    alex,
    [sam, reader],
    [
      ["/p/Harbor/front/wishes", { text: "x" }],
      ["/p/Harbor/front/changes/1/undo", {}],
      ["/p/Harbor/front/standard", { to: "work" }],
    ],
  );
  await site.noteTables("at the end");
}
