import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "@artifact/testing";
import { remove } from "../src/pages/delete.ts";
import { publishPage } from "../src/pages/publish.ts";
import { pause } from "../src/pause.ts";
import { loadState, rememberPublish } from "../src/profile.ts";
import { type CliFixture, cliFixture, useProfile } from "./cli-fixture.ts";
import { agent } from "./mcp-fixture.ts";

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
    if (method === "DELETE") return { json: { restore: `${site.origin}/settings/trash` } };
    const page = () => ({ id: ID, url: `${site.origin}/a/${ID}`, title: "Plan", version, versions: [] });
    if (method === "GET")
      return version ? { json: page() } : { status: 404, json: { error: { code: "not_found", message: "No page" } } };
    sent.push({ method, files: Object.keys((JSON.parse(body) as { files: object }).files).sort() });
    version++;
    return { json: page() };
  });
  useProfile(site);
  process.env["ARTIFACT_PROJECT"] = "";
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
    expect(await publishPage({ file_path: dir })).not.toHaveProperty("left_out");
    expect(sent).toEqual([{ method: "POST", files: ["app.js", "index.html"] }]);
  });

  it("says what else of a folder a page cannot have", async () => {
    const dir = folder({
      "index.html": "<p>plan</p>",
      "maps/harbour.png": "a picture",
      "maps/harbour.heic": "another",
      "all.zip": "both",
      "../look.css": "p {}",
      "../more/x.css": "p {}",
    });
    symlinkSync("../look.css", join(dir, "look.css"));
    symlinkSync("../more", join(dir, "more"));
    const names = (text: string) =>
      /^Not published, as a page cannot have them: (.*)$/m.exec(text)?.[1]?.split(", ").sort();

    const { stdout } = await site.run(["publish", dir]);
    expect(names(stdout)).toEqual(["all.zip", "look.css (a link)", "maps/harbour.heic", "more (a link)"]);
    // A link that is named is meant.
    const { call } = await agent();
    const said = await call("publish", { file_path: dir, files: { "look.css": "../look.css" } });
    expect(names(said)).toEqual(["all.zip", "maps/harbour.heic", "more (a link)"]);
    expect(sent.map(({ files }) => files)).toEqual([
      ["index.html", "maps/harbour.png"],
      ["index.html", "look.css", "maps/harbour.png"],
    ]);

    for (let n = 1; n <= 9; n++) writeFileSync(join(dir, `${n}.zip`), "");
    expect((await site.run(["publish", dir])).stdout).toMatch(/\.zip, .*, and 3 more$/m);
  });
});

describe("what this computer notes of a publish", () => {
  it("takes nothing away that another command notes at the same moment", async () => {
    const file = join(folder({ "plan.html": "<p>plan</p>" }), "plan.html");
    const [notes, lock] = [join(site.profile, "state.json"), join(site.profile, "state.lock")];
    writeFileSync(lock, String(process.pid)); // the other command has read the notes
    const published = publishPage({ file_path: file });
    while (!sent.length) await pause(10);
    await pause(200);
    writeFileSync(notes, JSON.stringify({ files: { "/other.html": { id: "other", url: "u", version: 1 } } }));
    rmSync(lock);
    await published;
    expect(Object.keys(loadState().files).sort()).toEqual([file, "/other.html"].sort());
  });

  it("cannot be written: the page is there all the same, and its address is told", async () => {
    const file = join(folder({ "plan.html": "<p>plan</p>" }), "plan.html");
    chmodSync(site.profile, 0o500);
    try {
      const r = await site.run(["publish", file]);
      expect(r).toMatchObject({ code: 0, stderr: "" });
      expect(r.stdout).toMatch(
        new RegExp(
          `^Published: ${site.origin}/a/${ID} \\(version 1, private\\)\nThis computer could not note which page the file is \\(EACCES.*\\)\\. Name the page when you publish it again`,
        ),
      );
      // Nor is a page that was moved to the trash told to be there still.
      expect(await remove.run({ url: `${site.origin}/a/${ID}` })).toEqual({ restore: `${site.origin}/settings/trash` });
    } finally {
      chmodSync(site.profile, 0o700);
    }
    await rememberPublish(file, { id: ID, url: "u", version: 1 });
    await remove.run({ url: `${site.origin}/a/${ID}` });
    expect(loadState().files).toEqual({});
  });
});
