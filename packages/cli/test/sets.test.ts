import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "@artifact/testing";
import { ArtifactError } from "../src/client.ts";
import { publishPage } from "../src/pages/publish.ts";
import { formatSet, publishSet } from "../src/pages/sets.ts";
import { formatPageStatus, pageStatus } from "../src/pages/status.ts";
import { paths, saveConfig } from "../src/profile.ts";

/** A stand-in for the Worker: it takes any blob and answers POST /api/v1/sets with every page created. */
let server: Server;
let host = "";
let setRequest: any;
/** The pages DELETE was asked for, and what the stand-in says of each: left out, in the trash already. */
let deleted: string[];
let left: { key: string; id: string; url: string }[];
/** What the stand-in says each page's bar shows, by the page's place in the set file; undefined says nothing, like servers older than 0.8.0. */
let bars: unknown[];
/** What it answers GET /api/v1/artifacts/:id with. */
let detailBody: unknown;
const read = (req: IncomingMessage) =>
  new Promise<string>((done) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => done(body));
  });

beforeEach(async () => {
  process.env["XDG_CONFIG_HOME"] = mkdtempSync(join(tmpdir(), "artifact-sets-"));
  process.env["ARTIFACT_KEYRING"] = "file";
  setRequest = undefined;
  deleted = [];
  bars = [];
  detailBody = undefined;
  server = createServer(async (req, res) => {
    const body = await read(req);
    res.setHeader("content-type", "application/json");
    if (req.url === "/api/v1/blobs/check") return res.end(JSON.stringify({ missing: JSON.parse(body).hashes }));
    if (req.url?.startsWith("/api/v1/blobs/")) {
      res.statusCode = 201;
      return res.end();
    }
    if (req.url === "/api/v1/sets") {
      setRequest = JSON.parse(body);
      const pages = setRequest.pages.map((p: any, i: number) => ({
        key: p.key,
        id: `${"a".repeat(15)}${i}`,
        url: `http://${host}/a/${"a".repeat(15)}${i}`,
        version: 1,
        status: i === 1 ? "restored" : "created",
        source: bars[i],
      }));
      left = ["b", "d"].map((c) => ({
        key: `film/old-${c}`,
        id: c.repeat(16),
        url: `http://${host}/a/${c.repeat(16)}`,
      }));
      return res.end(JSON.stringify({ set: setRequest.key, project: "MyComputer", pages, left }));
    }
    if (req.method === "GET" && req.url?.startsWith("/api/v1/artifacts/") && detailBody)
      return res.end(JSON.stringify(detailBody));
    if (req.method === "DELETE" && req.url?.startsWith("/api/v1/artifacts/")) {
      const id = req.url.slice("/api/v1/artifacts/".length);
      deleted.push(id);
      if (id === "d".repeat(16)) {
        res.statusCode = 404;
        return res.end(
          JSON.stringify({
            error: { code: "not_found", message: "No artifact has this id (or it is already in the trash)." },
          }),
        );
      }
      return res.end(JSON.stringify({ trashed: true, restore: `http://${host}/settings#trash` }));
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: { code: "not_found", message: req.url } }));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  saveConfig({ host, device_id: "dev1" });
  mkdirSync(join(paths.key(), ".."), { recursive: true });
  writeFileSync(paths.key(), generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }));
});

afterEach(() => new Promise<void>((done) => server.close(() => done())));

function build(set: unknown): string {
  const dir = mkdtempSync(join(tmpdir(), "artifact-set-build-"));
  mkdirSync(join(dir, "film"));
  writeFileSync(join(dir, "index.html"), '<title>Map</title><h1>The map</h1><a href="film/key.html">film</a>');
  writeFileSync(join(dir, "film", "key.html"), "<h1>Typing a key</h1>");
  writeFileSync(join(dir, "shared.js"), "1");
  writeFileSync(join(dir, "artifact-set.json"), JSON.stringify(set));
  return dir;
}

const SET = {
  set: "atlas",
  title: "The map",
  source: { repo: "MyComputer", commit: "4a9a5f5", generator: "MyAtlas 3974836" },
  pages: [
    { key: "map", title: "The map", entry: "index.html" },
    { key: "film/key", title: "Typing a key", entry: "film/key.html", parent: "map", text: "steps of the film" },
  ],
};

describe("publishing a folder with artifact-set.json", () => {
  it("sends every file but the set file, each page with its text, and takes the page at url as the top page", async () => {
    const r = await publishSet({ file_path: build(SET), url: `http://${host}/a/${"c".repeat(16)}` });
    expect(Object.keys(setRequest.files).sort()).toEqual(["film/key.html", "index.html", "shared.js"]);
    expect(setRequest).toMatchObject({
      key: "atlas",
      title: "The map",
      source: SET.source,
      adopt: { map: "c".repeat(16) },
    });
    expect(setRequest.project).toBeUndefined(); // the adopted page's project
    expect(setRequest.pages[0]).toMatchObject({ key: "map", entry: "index.html" });
    expect(setRequest.pages[0].text.split("\n")).toEqual(["Map", "The map", "film"]); // read from the HTML
    expect(setRequest.pages[1]).toMatchObject({ key: "film/key", parent: "map", text: "steps of the film" });
    expect(r).toMatchObject({
      url: `http://${host}/a/${"a".repeat(15)}0`,
      created: true,
      files: 3,
      uploaded: 3,
      project: "MyComputer",
    });
    const text = formatSet(r);
    expect(text).toContain("Set of 2 pages (private, in MyComputer; 3 files, 3 uploaded):");
    expect(text).toMatch(/film\/key\s+Restored\s+http:\/\/127\.0\.0\.1:\d+\/a\/a{15}1 \(version 1\)/);
    expect(text).toContain("Not in this build any more (kept; --prune moves them to the trash):");
    expect(text).toContain(`  film/old-b  http://${host}/a/${"b".repeat(16)}`);
    expect(deleted).toEqual([]);
    expect(r.source).toEqual(SET.source);
    expect(text).not.toContain("bar"); // this stand-in, like an older server, does not say what the bars show
  });

  it("says what the pages' bars say, and which ones do not name the build just sent", async () => {
    bars = [SET.source, SET.source];
    expect(formatSet(await publishSet({ file_path: build(SET) }))).toMatch(
      /\nEach page's bar says: from MyComputer 4a9a5f5$/,
    );
    bars = [SET.source, { repo: "MyComputer", commit: "a719efe", dirty: true }];
    const text = formatSet(await publishSet({ file_path: build(SET) }));
    expect(text).not.toContain("Each page's bar says");
    expect(text).toContain(
      "This build was made from MyComputer 4a9a5f5, but these pages' bars say otherwise:\n  film/key  from MyComputer a719efe + changes",
    );
    expect(text).not.toMatch(/\n {2}map\s+from/);
    bars = [null, SET.source];
    expect(formatSet(await publishSet({ file_path: build(SET) }))).toContain(
      "bars say otherwise:\n  map       nothing",
    );
  });

  it("with prune, moves the pages the build no longer has to the trash", async () => {
    const r = await publishSet({ file_path: build(SET), prune: true });
    // One answers that it is in the trash already: it is gone all the same.
    expect(deleted).toEqual(["b".repeat(16), "d".repeat(16)]);
    expect(r.left).toEqual([]);
    expect(r.trashed.map((p) => p.key)).toEqual(["film/old-b", "film/old-d"]);
    const text = formatSet(r);
    expect(text).not.toContain("kept;");
    expect(text).toContain("Not in this build any more, so moved to the trash (restorable for 30 days):");
    expect(text).toContain(`  film/old-d  http://${host}/a/${"d".repeat(16)}`);
  });

  it("artifact status <url> says what the page's bar says it was made from", async () => {
    const url = `http://${host}/a/${"a".repeat(16)}`;
    const page = {
      id: "a".repeat(16),
      url,
      title: "The map",
      description: null,
      project: "MyComputer",
      parent: null,
      position: 1,
      labels: [],
      restriction: null,
      version: 3,
      updated_at: "2026-12-06T01:02:03Z",
      allow_connect: [],
      linked_from: [],
      links_to: [],
    };
    const version = (n: number, source?: unknown) => ({
      version: n,
      entry: "index.html",
      files: {},
      created_by: "dev1",
      created_at: "2026-12-06T01:02:03Z",
      ...(source === undefined ? {} : { source }),
    });
    detailBody = {
      ...page,
      versions: [version(3, { ...SET.source, dirty: true }), version(2, { repo: "MyComputer", commit: "28adebb" })],
    };
    const status = await pageStatus(url);
    expect(status).toMatchObject({
      title: "The map",
      version: 3,
      project: "MyComputer",
      bar: "from MyComputer 4a9a5f5 + changes",
    });
    expect(formatPageStatus(status)).toBe(
      `The map\n${url} (version 3, updated 2026-12-06T01:02:03Z, in MyComputer)\nIts bar says: from MyComputer 4a9a5f5 + changes (made by MyAtlas 3974836)`,
    );
    detailBody = { ...page, versions: [version(3, null)] };
    expect(formatPageStatus(await pageStatus(url))).toContain("\nIts bar says nothing of what it was made from.");
    detailBody = { ...page, versions: [version(3)] }; // an older server says nothing either way
    const older = await pageStatus(url);
    expect(older).not.toHaveProperty("bar");
    expect(formatPageStatus(older)).not.toContain("bar");
  });

  it("refuses a set file that does not hold together, and options that belong to single pages", async () => {
    await expect(
      publishSet({ file_path: build({ ...SET, pages: [SET.pages[0], { ...SET.pages[1], parent: "nowhere" }] }) }),
    ).rejects.toThrow(/its parent nowhere is not a page of the set/);
    await expect(
      publishSet({ file_path: build({ ...SET, pages: [SET.pages[0], { ...SET.pages[1], entry: "film/none.html" }] }) }),
    ).rejects.toThrow(/film\/none\.html is not in/);
    await expect(publishSet({ file_path: build(SET), title: "x" })).rejects.toBeInstanceOf(ArtifactError);
    // Pruning is for a set's pages; a single page has none to prune.
    const page = join(mkdtempSync(join(tmpdir(), "artifact-page-")), "page.html");
    writeFileSync(page, "<h1>One page</h1>");
    await expect(publishPage({ file_path: page, prune: true })).rejects.toThrow(
      /--prune is for a folder with artifact-set\.json/,
    );
    expect(setRequest).toBeUndefined();
  });
});
