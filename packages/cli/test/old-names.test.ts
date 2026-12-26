/** Up to 0.10 this command was called `artifact`. What it left on a computer, and what a build wrote for it, goes on working. */
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "@rolltop/testing";
import { profileDir, profileName } from "../src/profile.ts";
import { detectProject } from "../src/project.ts";
import { installSkills, uninstallSkills } from "../src/setup/skills.ts";
import { type CliFixture, cliFixture } from "./cli-fixture.ts";

describe("a computer that was set up by the command of the old name", () => {
  let before: NodeJS.ProcessEnv;
  let base: string;
  beforeEach(() => {
    before = { ...process.env };
    base = mkdtempSync(join(tmpdir(), "old-names-"));
    process.env["XDG_CONFIG_HOME"] = base;
  });
  afterEach(() => {
    process.env = before;
  });

  it("keeps its folder, and a new one gets the new folder", () => {
    expect(profileDir("work")).toBe(join(base, "rolltop", "work"));
    mkdirSync(join(base, "artifact"));
    expect(profileDir("work")).toBe(join(base, "artifact", "work"));
    mkdirSync(join(base, "rolltop"));
    expect(profileDir("work")).toBe(join(base, "rolltop", "work"));
  });

  it("may still have its settings by the old names, and those by the new ones go before them", () => {
    process.env["ARTIFACT_PROFILE"] = "old";
    expect(profileName()).toBe("old");
    process.env["ROLLTOP_PROFILE"] = "new";
    expect(profileName()).toBe("new");
    expect(detectProject(base, { ARTIFACT_PROJECT: "Harbor" })).toBe("Harbor");
    expect(detectProject(base, { ARTIFACT_PROJECT: "Harbor", ROLLTOP_PROJECT: "" })).toBeUndefined();
  });

  it("gets rid of the skills with the old names, but not of somebody else's", () => {
    const skill = (name: string, file: string) => {
      mkdirSync(join(base, name));
      writeFileSync(join(base, name, file), "");
    };
    skill("selfhost-artifact-design", ".installed-by-artifact");
    skill("artifact-design", ".installed-by-artifact");
    skill("selfhost-artifact-publish", "SKILL.md");
    const { installed, removedLegacy } = installSkills(base);
    expect(installed).toEqual(["rolltop-design", "rolltop-publish"]);
    expect(removedLegacy).toEqual(["selfhost-artifact-design", "artifact-design"]);
    expect(existsSync(join(base, "selfhost-artifact-design"))).toBe(false);
    expect(uninstallSkills(base)).toEqual(["rolltop-design", "rolltop-publish"]);
    expect(existsSync(join(base, "selfhost-artifact-publish", "SKILL.md"))).toBe(true);
  });
});

describe("a set of pages whose build writes artifact-set.json", () => {
  let f: CliFixture;
  beforeEach(async () => {
    f = await cliFixture((_, url) => {
      if (url === "/api/v1/blobs/check") return { json: { missing: [] } };
      const pages = [
        { key: "top", id: "x7k2m9q4p1r8t3v6", url: "https://site.example/a/x", version: 1, status: "created" },
      ];
      return { json: { pages, left: [] } };
    });
  });
  afterEach(() => f.close());

  it("is published as a set, and the file of the new name goes before it", async () => {
    const dir = join(f.work, "atlas");
    mkdirSync(dir);
    const set = (title: string) =>
      JSON.stringify({ set: "atlas", title, pages: [{ key: "top", title, entry: "index.html" }] });
    writeFileSync(join(dir, "index.html"), "<h1>Atlas</h1>");
    writeFileSync(join(dir, "artifact-set.json"), set("Old atlas"));
    expect(await f.run(["publish", dir])).toMatchObject({ code: 0, stderr: "" });
    writeFileSync(join(dir, "rolltop-set.json"), set("Atlas"));
    expect(await f.run(["publish", dir])).toMatchObject({ code: 0, stderr: "" });
    const sent = f.bodies.filter((body) => body.includes('"set"') || body.includes('"pages"'));
    expect(sent.map((body) => (JSON.parse(body) as { title: string }).title)).toEqual(["Old atlas", "Atlas"]);
    expect(sent.join(), "neither of the two files is one of the pages'").not.toContain("-set.json");
  });
});
