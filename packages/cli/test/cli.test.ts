import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "@artifact/testing";
import { pageIdFrom, type Session } from "../src/client.ts";
import { ArtifactError } from "../src/error.ts";
import { forgetPage, loadState, originFor, rememberPublish } from "../src/profile.ts";
import { installSkills, uninstallSkills } from "../src/setup/skills.ts";
import { VERSION } from "../src/version.ts";
import { runCli } from "./cli-fixture.ts";

const session = { origin: "https://artifacts.example.com" } as Session;

describe("pageIdFrom", () => {
  it("reads the id of a page from its address", () => {
    expect(pageIdFrom(session, "https://artifacts.example.com/a/x7k2m9q4p1r8t3v6")).toBe("x7k2m9q4p1r8t3v6");
    expect(pageIdFrom(session, "https://artifacts.example.com/a/x7k2m9q4p1r8t3v6/v/3")).toBe("x7k2m9q4p1r8t3v6");
  });

  it("refuses the address of another site", () => {
    expect(() => pageIdFrom(session, "https://evil.example/a/x7k2m9q4p1r8t3v6")).toThrow(ArtifactError);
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

  it("remembers which file was published as which page", async () => {
    await rememberPublish("/a/page.html", { id: "x", url: "u", version: 1 });
    await rememberPublish("/a/page.html", { id: "x", url: "u", version: 2 });
    expect(loadState().files["/a/page.html"]).toEqual({ id: "x", url: "u", version: 2 });
    await forgetPage("x");
    expect(loadState().files).toEqual({});
  });
});

describe("skills", () => {
  it("installs, reinstalls and removes only its own skill folders", () => {
    const dir = mkdtempSync(join(tmpdir(), "skills-"));
    mkdirSync(join(dir, "okiba-design"));
    writeFileSync(join(dir, "okiba-design", "SKILL.md"), "someone else's");

    const first = installSkills(dir);
    expect(first.skipped).toEqual(["okiba-design"]);
    expect(first.installed).toEqual(["okiba-publish"]);
    expect(readFileSync(join(dir, "okiba-design", "SKILL.md"), "utf8")).toBe("someone else's");

    expect(installSkills(dir).installed).toEqual(["okiba-publish"]);
    expect(uninstallSkills(dir)).toEqual(["okiba-publish"]);
    expect(existsSync(join(dir, "okiba-publish"))).toBe(false);
    expect(existsSync(join(dir, "okiba-design", "SKILL.md"))).toBe(true);
  });
});
