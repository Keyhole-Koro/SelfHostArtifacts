// All that the site has, asked for by those who may not have it: somebody signed out, a browser that is only for looking,
// a person without a role, and a computer that the site does not know. A route that has lost its lock shows here,
// whichever it is, for the version itself says which it has.

import { Computer, PUBLIC } from "../site.mjs";

export default async function strangers(open) {
  const site = open(PUBLIC);
  const { nobody, reader, sam, laptop } = await site.everybody();
  const files = { "index.html": "<title>Harbor plan</title>" };
  const id = await laptop.publish("Harbor plan", files, { project: "Harbor" });
  await laptop.send("POST", "/api/v1/issues", { project: "Harbor", key: "HAR", title: "Find oil" });
  const stranger = new Computer(site, "strange-laptop");
  stranger.id = "0123456789abcdef";

  // What is there stands in place of the names in a route, where it is easy: /a/:id/v/:version{[0-9]+}
  const [version, key, sha256] = ["1", "HAR-1", "0".repeat(64)];
  const there = { id, version, key, sha256 };
  const inPlace = (route) =>
    route
      .replace(/:name\{[^/]*/, `${sha256}.png`)
      .replace(/:(\w+)(?:\{([^/]*)\})?/g, (_, name, pattern) => fitting(pattern, there[name] ?? "Harbor"))
      .replace("*", "index.html");
  /** What a route takes: `it`, or the first of its words, or a number. */
  const fitting = (pattern, it) =>
    !pattern || new RegExp(`^(?:${pattern})$`).test(it) ? it : (/^\w+(?=\|)/.exec(pattern)?.[0] ?? "1");

  for (const [method, route] of site.routes) {
    if (route === "/auth/logout") continue; // they would all be signed out for the rest
    const path = inPlace(route);
    const isApi = route.startsWith("/api/");
    for (const who of isApi ? [nobody] : [nobody, reader, sam])
      await (method === "GET" ? who.get(path) : who.call(method, path, {}));
    if (isApi) await (method === "GET" ? stranger.get(path) : stranger.send(method, path, {}));
  }
  await site.noteTables("at the end");
}
