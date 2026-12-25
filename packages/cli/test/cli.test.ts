import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "@artifact/testing";
import { artifactIdFromUrl, type Session } from "../src/client.ts";
import { ArtifactError } from "../src/error.ts";
import { forgetArtifact, loadState, originFor, rememberPublish } from "../src/profile.ts";
import { installSkills, uninstallSkills } from "../src/setup/skills.ts";
import { VERSION } from "../src/version.ts";
import { runCli } from "./cli-fixture.ts";

const session = { origin: "https://artifacts.example.com" } as Session;

describe("artifactIdFromUrl", () => {
  it("reads the id from an artifact URL", () => {
    expect(artifactIdFromUrl(session, "https://artifacts.example.com/a/x7k2m9q4p1r8t3v6")).toBe("x7k2m9q4p1r8t3v6");
    expect(artifactIdFromUrl(session, "https://artifacts.example.com/a/x7k2m9q4p1r8t3v6/v/3")).toBe("x7k2m9q4p1r8t3v6");
  });

  it("refuses URLs of another deployment", () => {
    expect(() => artifactIdFromUrl(session, "https://evil.example/a/x7k2m9q4p1r8t3v6")).toThrow(ArtifactError);
  });
});

describe("originFor", () => {
  it("uses http only for localhost", () => {
    expect(originFor("localhost:8787")).toBe("http://localhost:8787");
    expect(originFor("artifacts.example.com")).toBe("https://artifacts.example.com");
  });
});

describe("the version", () => {
  it("is what version and --version say, on a computer where nothing is set up", async () => {
    const env = { HOME: mkdtempSync(join(tmpdir(), "artifact-version-")) };
    for (const asked of ["version", "--version"])
      expect(await runCli([asked], env), asked).toMatchObject({ code: 0, stdout: `${VERSION}\n`, stderr: "" });
  });
});

describe("state", () => {
  beforeEach(() => {
    process.env["XDG_CONFIG_HOME"] = mkdtempSync(join(tmpdir(), "artifact-test-"));
  });

  it("remembers which file was published as which artifact", () => {
    rememberPublish("/a/page.html", { id: "x", url: "u", version: 1 });
    rememberPublish("/a/page.html", { id: "x", url: "u", version: 2 });
    expect(loadState().files["/a/page.html"]).toEqual({ id: "x", url: "u", version: 2 });
    forgetArtifact("x");
    expect(loadState().files).toEqual({});
  });
});

describe("skills", () => {
  it("removes our skills installed under the old names, and only ours", () => {
    const dir = mkdtempSync(join(tmpdir(), "skills-"));
    mkdirSync(join(dir, "artifact-design"));
    writeFileSync(join(dir, "artifact-design", ".installed-by-artifact"), "");
    mkdirSync(join(dir, "artifact-publish"));
    writeFileSync(join(dir, "artifact-publish", "SKILL.md"), "not ours");

    const r = installSkills(dir);
    expect(r.removedLegacy).toEqual(["artifact-design"]);
    expect(existsSync(join(dir, "artifact-design"))).toBe(false);
    expect(existsSync(join(dir, "artifact-publish", "SKILL.md"))).toBe(true);
    expect(r.installed).toEqual(["selfhost-artifact-design", "selfhost-artifact-publish"]);
  });

  it("installs, reinstalls and removes only its own skill folders", () => {
    const dir = mkdtempSync(join(tmpdir(), "skills-"));
    mkdirSync(join(dir, "selfhost-artifact-design"));
    writeFileSync(join(dir, "selfhost-artifact-design", "SKILL.md"), "someone else's");

    const first = installSkills(dir);
    expect(first.skipped).toEqual(["selfhost-artifact-design"]);
    expect(first.installed).toEqual(["selfhost-artifact-publish"]);
    expect(readFileSync(join(dir, "selfhost-artifact-design", "SKILL.md"), "utf8")).toBe("someone else's");

    expect(installSkills(dir).installed).toEqual(["selfhost-artifact-publish"]);
    expect(uninstallSkills(dir)).toEqual(["selfhost-artifact-publish"]);
    expect(existsSync(join(dir, "selfhost-artifact-publish"))).toBe(false);
    expect(existsSync(join(dir, "selfhost-artifact-design", "SKILL.md"))).toBe(true);
  });
});
