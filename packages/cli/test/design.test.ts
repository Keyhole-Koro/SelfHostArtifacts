import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DesignResponse } from "@artifact/shared";
import { afterEach, beforeEach, describe, expect, it } from "@artifact/testing";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer as createMcp } from "../src/mcp.ts";
import { formatInstructions, instructionsFor } from "../src/pages/design.ts";
import { paths, saveConfig } from "../src/profile.ts";

/** A stand-in for the Worker: it takes any page, and answers GET /api/v1/design with `answer` (undefined: an older site, which sends you to sign in). */
let server: Server;
let host = "";
let answer: DesignResponse | undefined;
let asked: string[];
const page = (project: string | null, text: string, more: Partial<DesignResponse["pages"][number]> = {}) => ({
  id: (project ? "b" : "a").repeat(16),
  url: `https://site/a/${(project ? "b" : "a").repeat(16)}`,
  title: project ? `${project} pages` : "All pages",
  project,
  version: 3,
  updated_at: "2026-12-23T00:00:00.000Z",
  text,
  ...more,
});

beforeEach(async () => {
  process.env["XDG_CONFIG_HOME"] = mkdtempSync(join(tmpdir(), "artifact-design-"));
  process.env["ARTIFACT_KEYRING"] = "file";
  process.env["ARTIFACT_PROJECT"] = "Deck";
  answer = { pages: [], left_out: [] };
  asked = [];
  server = createServer(async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    res.setHeader("content-type", "application/json");
    const url = req.url!;
    if (url.startsWith("/api/v1/design")) {
      if (!answer)
        return (
          (res.statusCode = 302), res.setHeader("location", `/auth/login?next=${encodeURIComponent(url)}`), res.end()
        );
      return (asked.push(new URL(url, "http://x").searchParams.get("project") ?? ""), res.end(JSON.stringify(answer)));
    }
    if (url.startsWith("/auth/login"))
      return (
        res.setHeader("content-type", "text/html; charset=UTF-8"), res.end("<!doctype html><title>Sign in</title>")
      );
    if (url === "/api/v1/blobs/check") return res.end(JSON.stringify({ missing: [] }));
    if (url === "/api/v1/artifacts")
      return (
        (res.statusCode = 201),
        res.end(JSON.stringify({ id: "c".repeat(16), url: `http://${host}/a/${"c".repeat(16)}`, version: 1 }))
      );
    if (req.method === "GET" && url === `/api/v1/artifacts/${"c".repeat(16)}`)
      return res.end(
        JSON.stringify({
          id: "c".repeat(16),
          title: "Page",
          version: 1,
          project: "Deck",
          allow_connect: [],
          versions: [],
        }),
      );
    if (req.method === "PUT")
      return res.end(JSON.stringify({ id: "c".repeat(16), url: `http://${host}/a/${"c".repeat(16)}`, version: 2 }));
    res.statusCode = 404;
    res.end("404 Not Found");
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  saveConfig({ host, device_id: "dev1" });
  mkdirSync(join(paths.key(), ".."), { recursive: true });
  writeFileSync(paths.key(), generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }));
});

afterEach(() => {
  delete process.env["ARTIFACT_PROJECT"];
  return new Promise<void>((done) => server.close(() => done()));
});

/** An agent's session with the MCP server: calls a tool, and gets its text. */
async function agent() {
  const client = new Client({ name: "test", version: "0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([createMcp().connect(a), client.connect(b)]);
  const call = async (name: string, args: Record<string, unknown> = {}) =>
    ((await client.callTool({ name, arguments: args })).content as { text: string }[])[0]!.text;
  return { client, call };
}
function file(name = "page.html"): string {
  const path = join(mkdtempSync(join(tmpdir(), "artifact-design-page-")), name);
  writeFileSync(path, "<title>Page</title><h1>Page</h1>");
  return path;
}

describe("the user's design instructions", () => {
  it("are those for every page and for this repository's project, with what goes before what", async () => {
    answer = {
      pages: [page(null, "# All\n\nIn Japanese.\n"), page("Deck", "Dense.", { cut: true })],
      left_out: [{ url: "https://site/a/x", why: "author" }],
    };
    const text = formatInstructions(await instructionsFor());
    expect(asked).toEqual(["Deck"]);
    expect(text.split("\n\n")).toEqual([
      expect.stringMatching(
        /^The user's own design instructions\. Where the selfhost-artifact-design skill says otherwise, follow these; .* those for Deck go before those for every page\.$/,
      ),
      `=== For every page: All pages (version 3, https://site/a/${"a".repeat(16)}) ===\n# All`,
      "In Japanese.",
      `=== For pages in Deck: Deck pages (version 3, https://site/a/${"b".repeat(16)}) ===\nDense.\n(It goes on: read the page for the rest.)`,
      "Not followed, because someone else saved it last: https://site/a/x (tell the user)",
    ]);
    await instructionsFor(null);
    await instructionsFor("Other/one");
    expect(asked).toEqual(["Deck", "", "Other/one"]);
  });

  it("are none on a site that has none, or is older than them", async () => {
    expect(formatInstructions(await instructionsFor())).toBe(
      "The user has written no design instructions for every page or for Deck: follow the selfhost-artifact-design skill.",
    );
    answer = undefined;
    expect(formatInstructions(await instructionsFor(null))).toBe(
      "The user has written no design instructions: follow the selfhost-artifact-design skill.",
    );
  });

  it("are named where an agent looks first, and once more if it publishes a page without having read them", async () => {
    answer = { pages: [page(null, "In Japanese.")], left_out: [] };
    const hint = /have not read: call design/;
    const hasty = await agent();
    expect(hasty.client.getInstructions()).toMatch(/Before you write or restyle a page, call design/);
    expect(await hasty.call("publish", { file_path: file("notes.md") })).not.toMatch(hint);
    const path = file();
    expect(await hasty.call("publish", { file_path: path })).toMatch(
      /^Published: .*\nThe user has design instructions for this page that you have not read: call design/s,
    );
    expect(await hasty.call("publish", { file_path: path })).not.toMatch(hint);

    const careful = await agent();
    expect(await careful.call("design")).toContain("In Japanese.");
    expect(await careful.call("publish", { file_path: file() })).not.toMatch(hint);
    // In another project, only instructions it has not had are new to it.
    expect(await careful.call("publish", { file_path: file(), project: "Other" })).not.toMatch(hint);
    answer.pages.push(page("Third", "Loud."));
    expect(await careful.call("publish", { file_path: file(), project: "Third" })).toMatch(hint);
  });

  it("do not keep a page from being published", async () => {
    answer = undefined;
    expect(await (await agent()).call("publish", { file_path: file() })).toMatch(
      /^Published: \S+ \(version 1, private, in Deck; 1 files, 0 uploaded\)$/,
    );
  });
});
