/** The site is at another host now. What the command does at the old one, on its way, and at the new one. */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { HOSTS_HEADER } from "@rolltop/shared";
import { afterEach, beforeEach, describe, expect, it, mock } from "@rolltop/testing";
import { hostsNamed } from "../src/moved.ts";
import { type CliFixture, useProfile } from "./cli-fixture.ts";
import { agent } from "./mcp-fixture.ts";
import { CHEAP, goesTo, ID, page, siteOnTwoHosts, type TwoHosts } from "./two-hosts.ts";

let t: TwoHosts;
let before: CliFixture;
let now: CliFixture;

beforeEach(async () => {
  t = await siteOnTwoHosts();
  ({ before, now } = t);
  useProfile(before);
  process.env["ROLLTOP_PROJECT"] = "";
});
afterEach(async () => {
  delete process.env["ROLLTOP_PROJECT"];
  await t.close();
});

describe("a site that has moved", () => {
  it("is followed with the same key, which is said once and not on standard output", async () => {
    const [was, pem] = [t.config(), t.key()];
    t.moveTo("now");
    const r = await before.run(["list", "--json"]);
    expect(r).toMatchObject({ code: 0, stderr: goesTo(now) });
    expect(JSON.parse(r.stdout)).toMatchObject({ id: ID });
    expect(t.config()).toEqual({ ...was, host: t.hosts.now, other_hosts: [t.hosts.before] });
    expect(t.key()).toBe(pem);
    expect(now.requests).toEqual([CHEAP]);

    const asked = before.requests.length;
    expect(await before.run(["list"])).toMatchObject({ code: 0, stderr: "" });
    expect(before.requests).toHaveLength(asked);
    expect(now.requests).toHaveLength(2);
  });

  it("is followed back in the same way", async () => {
    const was = t.config();
    t.moveTo("now");
    await before.run(["list"]);
    t.moveTo("before");
    expect(await before.run(["list"])).toMatchObject({ code: 0, stderr: goesTo(before) });
    expect(t.config()).toEqual({ ...was, other_hosts: [t.hosts.now] });
  });

  it("is said by one of several commands that hear of it at the same time", async () => {
    t.moveTo("now");
    const all = await Promise.all([1, 2, 3].map(() => before.run(["list"])));
    expect(all.map(({ code }) => code)).toEqual([0, 0, 0]);
    expect(all.map(({ stderr }) => stderr).join("")).toBe(goesTo(now));
    expect(t.config().host).toBe(t.hosts.now);
  });

  it("is not followed to a host that does not take this computer's key, or says that it is not the one", async () => {
    const was = t.config();
    const refused = { error: { code: "unknown_device", message: "This device is not registered." } };
    for (const says of [() => ({ status: 401, json: refused }), () => "hang up" as const, () => ({ text: "Parked" })]) {
      t.moveTo("now");
      t.first = { now: says };
      expect(await before.run(["list"])).toMatchObject({ code: 0, stderr: "" });
      expect(t.config()).toEqual({ ...was, other_hosts: [t.hosts.now] });
      writeFileSync(join(before.profile, "move-tried.json"), "{}");
    }
    t.first = {};
    t.named = { before: `${t.hosts.now}, ${t.hosts.before}`, now: `${t.hosts.before}, ${t.hosts.now}` };
    expect(await before.run(["list"])).toMatchObject({ code: 0, stderr: "" });
    expect(t.config().host).toBe(t.hosts.before);
    expect(now.requests).toHaveLength(4);
  });

  it("is tried again after ten minutes and not with every command, when the new host does not answer yet", async () => {
    t.moveTo("now");
    t.first = { now: () => "hang up" };
    await before.run(["list"]);
    t.first = {};
    expect(await before.run(["list"])).toMatchObject({ code: 0, stderr: "" });
    expect(now.requests).toHaveLength(1);
    const tried = join(before.profile, "move-tried.json");
    const note = JSON.parse(readFileSync(tried, "utf8")) as { at: string };
    writeFileSync(tried, JSON.stringify({ ...note, at: new Date(Date.parse(note.at) - 11 * 60_000).toISOString() }));
    expect(await before.run(["list"])).toMatchObject({ code: 0, stderr: goesTo(now) });
  });

  it("does not hold up a command for long when the new host never answers", async () => {
    t.moveTo("now");
    t.first = { now: () => "wait" };
    const began = Date.now();
    expect(await before.run(["list"])).toMatchObject({ code: 0, stderr: "" });
    expect(Date.now() - began).toBeLessThan(9000);
  });

  it("is not looked for by a command that a program waits for", async () => {
    t.moveTo("now");
    expect(
      await before.run(["issue", "work", "HAR-1", "--session", "claude:1", "--state", "working", "--json"]),
    ).toMatchObject({
      stderr: "",
    });
    expect(before.requests).toHaveLength(1);
    expect(now.requests).toEqual([]);
  });

  it("names hosts and nothing else", async () => {
    const was = t.config();
    for (const wrong of ["", ",", "x@evil.example", "evil.example/x", "not a host", `${t.hosts.now}, not a host`]) {
      t.named.before = wrong;
      expect(await before.run(["list"]), wrong).toMatchObject({ code: 0, stderr: "" });
      expect(t.config(), wrong).toEqual(was);
    }
    expect(now.requests).toEqual([]);
  });

  it("is said by the site itself, and not by what it has led the command to", async () => {
    const was = t.config();
    t.named = { now: `${t.hosts.now}, ${t.hosts.before}` };
    t.first = { before: () => ({ location: `${now.origin}/elsewhere` }) };
    await before.run(["list"]);
    expect(t.config()).toEqual(was);
    expect(now.requests).toEqual(["GET /elsewhere"]);
  });

  it("does not lead from the internet to a program on this computer", () => {
    const says = (hosts: string) => new Response(null, { headers: { [HOSTS_HEADER]: hosts } });
    const [site, named] = ["https://pages.example.com", "rolltop.example.com, pages.example.com"];
    expect(hostsNamed(says(named), site)).toEqual(["rolltop.example.com", "pages.example.com"]);
    expect(hostsNamed(says(`localhost:8787, ${named}`), site)).toEqual([]);
  });

  it("is noted without a word as long as it only has another address too", async () => {
    t.named.before = `${t.hosts.before}, ${t.hosts.now}`;
    expect(await before.run(["list"])).toMatchObject({ code: 0, stderr: "" });
    expect(t.config().other_hosts).toEqual([t.hosts.now]);
    expect(now.requests).toEqual([]);
    const status = await before.run(["status"]);
    expect(status.stdout).toContain(
      `Deployment: ${before.origin}\nIts other address: ${now.origin}\nDevice: laptop (dev1)\n`,
    );
  });

  it("is followed by an MCP server that runs all the while, which still knows what its agent has read", async () => {
    const said = mock.method(console, "error", () => undefined);
    try {
      const { call } = await agent();
      const file = join(before.work, "index.html");
      writeFileSync(file, "<h1>Tides</h1>");
      await call("publish", { file_path: file });
      expect(await call("read", { url: page(before) })).toContain("version 1 of 1");
      t.moveTo("now");
      expect(await call("list")).not.toMatch(/^ERROR/);
      expect(said.mock.calls.map(({ arguments: [words] }) => `${words}\n`)).toEqual([goesTo(now)]);
      const asked = before.requests.length;
      expect(await call("publish", { file_path: file })).toMatch(/^Updated: /);
      expect(await call("read", { url: page(before) })).toContain("version 1 of 1");
      expect(before.requests).toHaveLength(asked);
    } finally {
      said.mock.restore();
    }
  });
});

describe("the addresses of a site that has moved", () => {
  it("are its own, the old and the new, from the first command on", async () => {
    // Somebody opens the site at its new address and gives the address of a page to an agent.
    t.moveTo("now");
    expect(await before.run(["read", page(now)])).toMatchObject({
      code: 0,
      stderr: goesTo(now),
      stdout: "<h1>Tides</h1>",
    });
    for (const address of [page(before), page(now), `${page(before)}/v/1`])
      expect(await before.run(["read", address])).toMatchObject({ code: 0, stderr: "" });
    expect(await before.run(["open", `${before.origin}/issues`])).toMatchObject({ code: 0, stderr: "" });
  });

  it("are its own when a page is opened that this computer has not heard of", async () => {
    t.moveTo("now");
    expect(await before.run(["open", page(now)])).toMatchObject({ code: 0, stderr: goesTo(now) });
  });

  it("are refused in the same words as ever when the site cannot be asked about one", async () => {
    t.first = { before: () => "hang up" };
    for (const [command, words] of [
      ["read", "Not the address of a page of"],
      ["open", "Not a page of"],
    ] as const) {
      const { code, stderr } = await before.run([command, page(now)]);
      expect(code).toBe(1);
      expect(stderr).toContain(`${words} ${before.origin}: ${page(now)}\n`);
      expect(stderr).toContain(`Could not reach ${before.origin}`);
    }
  });

  it("do not make those of others its own", async () => {
    t.moveTo("now");
    await before.run(["list"]);
    for (const [command, words] of [
      ["read", "Not the address of a page of"],
      ["open", "Not a page of"],
    ] as const)
      expect(await before.run([command, `https://evil.example/a/${ID}`])).toMatchObject({
        code: 1,
        stderr: `${words} ${now.origin}: https://evil.example/a/${ID}\n`,
      });
  });

  it("are links to its pages in what is published, also by the first command", async () => {
    const file = join(before.work, "index.html");
    const other = ID.replace("x", "y");
    writeFileSync(file, `<a href="${page(before)}">a</a><a href="${now.origin}/a/${other}">b</a>`);
    t.moveTo("now");
    for (const _ of [1, 2]) expect(await before.run(["publish", file])).toMatchObject({ code: 0 });
    expect(t.links).toEqual([
      [ID, other],
      [ID, other],
    ]);
  });
});
