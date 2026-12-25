import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "@artifact/testing";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/mcp.ts";
import { publishPage } from "../src/pages/publish.ts";
import { read } from "../src/pages/read.ts";
import { type CliFixture, cliFixture } from "./cli-fixture.ts";

/** One page on a server that takes a new version only on top of the latest, as the Worker does. */
const ID = "x7k2m9q4p1r8t3v6";
let latest = 0;
let bases: unknown[] = [];

let f: CliFixture;
let file: string;
const page = () => `${f.origin}/a/${ID}`;

beforeEach(async () => {
  latest = 0;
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
        versions: Array.from({ length: latest }, (_, i) => ({ version: i + 1, entry: "page.html", files })),
      },
    };
  });
  process.env["XDG_CONFIG_HOME"] = join(f.work, "config");
  process.env["ARTIFACT_KEYRING"] = "file";
  process.env["ARTIFACT_PROJECT"] = "";
  delete process.env["ARTIFACT_PROFILE"];
  file = join(f.work, "page.html");
  writeFileSync(file, "<h1>Mine</h1>");
  await publishPage({ file_path: file });
  latest = 2; // someone else saved the page
});
afterEach(async () => {
  delete process.env["ARTIFACT_PROJECT"];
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
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await createServer().connect(serverSide);
    const client = new Client({ name: "seen-test", version: "0" });
    await client.connect(clientSide);
    const call = async (name: string, args: Record<string, unknown>) =>
      ((await client.callTool({ name, arguments: args })).content as { text: string }[])[0]!.text;
    await command("read", page());
    expect(await call("publish", { file_path: file })).toContain(refused);
    expect(await call("read", { url: page() })).toContain("version 2 of 2.");
    expect(await call("publish", { file_path: file })).toMatch(/^Updated: .* \(version 3, /);
    latest = 4;
    expect(await call("read", { url: page() })).toContain("version 4 of 4.");
    expect(await call("publish", { file_path: file })).toMatch(/^Updated: .* \(version 5, /);
    expect(bases).toEqual([1, 2, 4]);
    await client.close();
  });
});
