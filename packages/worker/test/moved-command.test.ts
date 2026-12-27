/** The command and the site together, while the site moves to another host and back. */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "@rolltop/testing";
import { type Computer, computer } from "./support/computer.ts";
import { ORIGIN, serve, serveBeside, siteAt } from "./support/runtime.ts";

let close: () => void;
let laptop: Computer;
let [before, now] = ["", ""];

beforeAll(async () => {
  close = await serve();
  before = new URL(ORIGIN).host;
  now = await serveBeside();
  laptop = await computer("laptop");
});
afterAll(() => {
  siteAt(before);
  close();
});

const settings = () => JSON.parse(readFileSync(join(laptop.profile, "config.json"), "utf8")) as Record<string, unknown>;
/** The address of the page that a command names, and what else it said. */
async function run(...args: string[]): Promise<{ url: string; stderr: string }> {
  const { code, stdout, stderr } = await laptop.run([...args, "--json"]);
  expect({ code, stderr: code ? stderr : "" }).toEqual({ code: 0, stderr: "" });
  return { url: (JSON.parse(stdout) as { url: string }).url, stderr };
}

it("a paired computer goes along, with its pages and all their addresses, and comes back", async () => {
  const file = join(laptop.home, "tides.html");
  writeFileSync(file, "<h1>Tides</h1>");
  const { url: old } = await run("publish", file);
  const was = settings();
  const goesTo = (host: string) =>
    `The site has moved to http://${host}. This computer goes on there with the same key.\n`;

  siteAt(now, before);
  const present = old.replace(before, now);
  writeFileSync(join(laptop.home, "harbor.html"), `<a href="${old}">Tides</a>`);
  // The first command does what it was asked for, and names the page where it is now.
  expect(await run("publish", join(laptop.home, "harbor.html"))).toMatchObject({ stderr: goesTo(now) });
  expect(settings()).toEqual({ ...was, host: now, other_hosts: [before] });
  for (const address of [old, present]) expect(await run("status", address)).toEqual({ url: present, stderr: "" });
  expect((await laptop.run(["read", old])).stdout).toBe("<h1>Tides</h1>");
  const { linked_from: from } = (await laptop.api("GET", `/api/v1/artifacts/${old.split("/a/")[1]}`)).body;
  expect(from).toHaveLength(1);
  expect(await laptop.run(["setup", "--host", now])).toMatchObject({ code: 0, stderr: "" });

  siteAt(before, now);
  expect(await run("publish", file)).toEqual({ url: old, stderr: goesTo(before) });
  expect(settings()).toEqual({ ...was, other_hosts: [now] });
});
