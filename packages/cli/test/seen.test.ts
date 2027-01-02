import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "@codesk/testing";
import { publishPage } from "../src/pages/publish.ts";
import { read } from "../src/pages/read.ts";
import { type CliFixture, cliFixture, useProfile } from "./cli-fixture.ts";
import { agent } from "./mcp-fixture.ts";

/** One page on a site that takes a new version only on top of the latest. */
const ID = "x7k2m9q4p1r8t3v6";
let latest = 0;
let computers = 0;
/** The version that a workflow on GitHub has sent. */
let byRun = 0;
let bases: unknown[] = [];

let f: CliFixture;
let file: string;
const page = () => `${f.origin}/a/${ID}`;

beforeEach(async () => {
  latest = byRun = 0;
  bases = [];
  f = await cliFixture((method, url, body) => {
    const files = { "page.html": {}, "data.json": {} };
    if (url === "/api/v1/blobs/check") return { json: { missing: [] } };
    if (method === "POST" || method === "PUT") {
      const base = (JSON.parse(body) as { base_version?: number }).base_version;
      if (method === "PUT") bases.push(base);
      if (method === "PUT" && base !== latest)
        return {
          status: 409,
          json: {
            error: {
              code: "version_conflict",
              message: `Version ${latest} is the latest. Read it, merge your changes into it, and publish again.`,
            },
          },
        };
      return { json: { id: ID, url: page(), version: ++latest } };
    }
    if (url.includes("/files/")) return { text: `<h1>Of ${url.split("/files/")[1]}</h1>` };
    return {
      json: {
        id: ID,
        url: page(),
        title: "T",
        project: null,
        version: latest,
        versions: Array.from({ length: latest }, (_, i) => ({
          version: i + 1,
          entry: "page.html",
          files,
          ...(i + 1 === byRun && { by_run: true }),
        })),
      },
    };
  });
  // What an MCP server has read is known by the computer that it runs on, and this one is new to each test.
  const config = { host: new URL(f.origin).host, device_id: `dev${++computers}`, device_name: "laptop" };
  writeFileSync(join(f.profile, "config.json"), JSON.stringify(config));
  useProfile(f);
  process.env["CODESK_PROJECT"] = "";
  file = join(f.work, "page.html");
  writeFileSync(file, "<h1>Mine</h1>");
  await publishPage({ file_path: file });
  latest = 2; // someone else saved the page
});
afterEach(async () => {
  delete process.env["CODESK_PROJECT"];
  await f.close();
});

const refused = "Version 2 is the latest. Read it,";
/** A command of its own, as a person or another agent runs it: what it prints, or says went wrong. */
const command = async (...args: string[]) => {
  const r = await f.run(args);
  return r.stdout + r.stderr;
};

describe("publishing after someone else saved the page", () => {
  it("is refused until its latest version was read, and then goes on top of that", async () => {
    expect(await command("publish", file)).toContain(refused);
    expect(await command("publish", file, "--url", page())).toContain(refused);
    expect(await command("read", page())).toContain("page.html?version=2");
    expect(await command("publish", file)).toMatch(/^Updated: .* \(version 3, /);
    expect(bases).toEqual([1, 1, 2]);

    // Saved once more: what was read before does not count for it.
    latest = 4;
    expect(await command("publish", file)).toContain("Version 4 is the latest.");
    await command("read", page(), "page.html", "--version", "4");
    expect(await command("publish", file)).toMatch(/^Updated: .* \(version 5, /);
  });

  it("is refused once to who holds the older file, also when somebody else on this computer has read the page", async () => {
    expect(await command("read", page())).toContain("page.html?version=2");
    expect(await command("publish", file)).toContain(refused);
    expect(await command("publish", file)).toContain(refused);
    await command("read", page());
    expect(await command("publish", file)).toMatch(/^Updated: .* \(version 3, /);
  });

  it("stays refused when an older version was read, or another of its files", async () => {
    await expect(publishPage({ file_path: file })).rejects.toThrow(refused);
    await read.run({ url: page(), version: 1 });
    await read.run({ url: page(), path: "data.json" });
    await expect(publishPage({ file_path: file })).rejects.toThrow(refused);
  });

  it("does not stop the reading when the notes of what was published are broken", async () => {
    writeFileSync(join(f.profile, "state.json"), "{ broken");
    expect((await read.run({ url: page() })).text).toContain("page.html?version=2");
  });

  it("goes through when the agent read it before with its own MCP server, and not when another process did", async () => {
    const { call } = await agent();
    await command("read", page());
    expect(await call("publish", { file_path: file })).toContain(refused);
    expect(await call("read", { url: page() })).toContain("version 2 of 2.");
    expect(await call("publish", { file_path: file })).toMatch(/^Updated: .* \(version 3, /);
    latest = 4;
    expect(await call("read", { url: page() })).toContain("version 4 of 4.");
    expect(await call("publish", { file_path: file })).toMatch(/^Updated: .* \(version 5, /);
    expect(bases).toEqual([1, 2, 4]);
  });
});

describe("reading what a workflow on GitHub has sent", () => {
  it("tells an agent that nobody has checked it, before the text", async () => {
    byRun = 2;
    const { call } = await agent();
    const said = await call("read", { url: page() });
    expect(said.indexOf("nobody has checked it")).toBeGreaterThan(0);
    expect(said.indexOf("nobody has checked it")).toBeLessThan(said.indexOf("--- page.html ---"));
    expect(await call("read", { url: page(), version: 1 })).not.toContain("nobody has checked it");
    // What a program reads is the page, and nothing else.
    expect(await command("read", page())).not.toContain("nobody has checked it");
  });
});
