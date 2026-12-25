import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "@artifact/testing";
import { publishPage } from "../src/pages/publish.ts";
import { type CliFixture, cliFixture } from "./cli-fixture.ts";

const ID = "x7k2m9q4p1r8t3v6";

/** A site with one page or none, which keeps what it is sent. */
let site: CliFixture;
let version: number;
let sent: { method: string; files: string[] }[];

beforeEach(async () => {
  version = 0;
  sent = [];
  site = await cliFixture((method, url, body) => {
    if (url === "/api/v1/blobs/check") return { json: { missing: [] } };
    const page = () => ({ id: ID, url: `${site.origin}/a/${ID}`, title: "Plan", version, versions: [] });
    if (method === "GET")
      return version ? { json: page() } : { status: 404, json: { error: { code: "not_found", message: "No page" } } };
    sent.push({ method, files: Object.keys((JSON.parse(body) as { files: object }).files).sort() });
    version++;
    return { json: page() };
  });
  process.env["XDG_CONFIG_HOME"] = join(site.work, "config");
  process.env["ARTIFACT_KEYRING"] = "file";
  process.env["ARTIFACT_PROJECT"] = "";
  delete process.env["ARTIFACT_PROFILE"];
});
afterEach(() => site.close());

function folder(files: Record<string, string>): string {
  const dir = mkdtempSync(join(site.work, "build-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, dirname(path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

describe("publishing", () => {
  it("makes no new page for an address that was named and is gone, only for one that it remembered itself", async () => {
    const file_path = join(folder({ "plan.html": "<p>plan</p>" }), "plan.html");
    await expect(publishPage({ file_path, url: `${site.origin}/a/${ID}` })).rejects.toThrow(/No page/);
    await publishPage({ file_path });
    version = 0;
    expect((await publishPage({ file_path })).created).toBe(true);
    expect(sent.map(({ method }) => method)).toEqual(["POST", "POST"]);
  });

  it("leaves out the hidden files of a folder, and node_modules", async () => {
    const dir = folder({
      "index.html": "<p>plan</p>",
      "app.js": "1",
      ".keys.json": "{}",
      ".git/config.json": "{}",
      "node_modules/x/x.js": "1",
    });
    await publishPage({ file_path: dir });
    expect(sent).toEqual([{ method: "POST", files: ["app.js", "index.html"] }]);
  });
});
