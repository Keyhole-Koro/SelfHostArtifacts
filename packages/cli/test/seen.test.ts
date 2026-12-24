import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createServer } from "../src/mcp.ts";
import { publish, read } from "../src/operations.ts";
import { cliFixture, type CliFixture } from "./cli-fixture.ts";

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
      if (method === "PUT" && base !== latest) return { status: 409, json: { error: { code: "version_conflict", message: `Version ${latest} is the latest. Read it, merge your changes into it, and publish again.` } } };
      return { json: { id: ID, url: page(), version: ++latest } };
    }
    if (url.includes("/files/")) return { text: `<h1>Of ${url.split("/files/")[1]}</h1>` };
    return { json: { id: ID, url: page(), title: "T", project: null, version: latest, versions: Array.from({ length: latest }, (_, i) => ({ version: i + 1, entry: "page.html", files })) } };
  });
  process.env["XDG_CONFIG_HOME"] = join(f.work, "config");
  process.env["ARTIFACT_KEYRING"] = "file";
  process.env["ARTIFACT_PROJECT"] = "";
  delete process.env["ARTIFACT_PROFILE"];
  file = join(f.work, "page.html");
  writeFileSync(file, "<h1>Mine</h1>");
  await publish({ filePath: file });
  latest = 2; // someone else saved the page
});
afterEach(async () => {
  delete process.env["ARTIFACT_PROJECT"];
  await f.close();
});

const refused = "Version 2 is the latest. Read it,";

describe("publishing after someone else saved the page", () => {
  it("is refused until its latest version was read, and then goes on top of that", async () => {
    await expect(publish({ filePath: file })).rejects.toThrow(refused);
    await expect(publish({ filePath: file, url: page() })).rejects.toThrow(refused);
    expect((await read(page())).text).toContain("page.html?version=2");
    expect(await publish({ filePath: file })).toMatchObject({ created: false, version: 3 });
    expect(bases).toEqual([1, 1, 2]);

    // Saved once more: what was read before does not count for it.
    latest = 4;
    await expect(publish({ filePath: file })).rejects.toThrow("Version 4 is the latest.");
    await read(page(), "page.html", 4);
    expect(await publish({ filePath: file, url: page() })).toMatchObject({ version: 5 });
  });

  it("stays refused when an older version was read, or another of its files", async () => {
    await read(page(), undefined, 1);
    await read(page(), "data.json");
    await expect(publish({ filePath: file })).rejects.toThrow(refused);
  });

  it("does not stop the reading when the notes of what was published are broken", async () => {
    writeFileSync(join(f.profile, "state.json"), "{ broken");
    expect((await read(page())).text).toContain("page.html?version=2");
  });

  it("goes through after the MCP tool read it", async () => {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await createServer().connect(serverSide);
    const client = new Client({ name: "seen-test", version: "0" });
    await client.connect(clientSide);
    const call = async (name: string, args: Record<string, unknown>) => ((await client.callTool({ name, arguments: args })).content as { text: string }[])[0]!.text;
    expect(await call("publish", { file_path: file })).toContain(refused);
    expect(await call("read", { url: page() })).toContain("version 2 of 2.");
    expect(await call("publish", { file_path: file })).toMatch(/^Updated: .* \(version 3, /);
    await client.close();
  });
});
