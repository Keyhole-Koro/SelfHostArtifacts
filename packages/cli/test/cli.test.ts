import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "@rolltop/testing";
import { pageIdFrom, type Session } from "../src/client.ts";
import { forgetPage, loadState, originFor, rememberPublish } from "../src/profile.ts";
import { installSkills, uninstallSkills } from "../src/setup/skills.ts";
import { VERSION } from "../src/version.ts";
import { runCli } from "./cli-fixture.ts";

const session = {
  origin: "https://rolltop.example.com",
  origins: ["https://rolltop.example.com", "https://pages.example.com"],
} as Session;

describe("pageIdFrom", () => {
  it("reads the id of a page from its address, also from one where the site was before", async () => {
    for (const address of ["https://rolltop.example.com", "https://pages.example.com"])
      for (const rest of ["", "/v/3"])
        expect(await pageIdFrom(session, `${address}/a/x7k2m9q4p1r8t3v6${rest}`)).toBe("x7k2m9q4p1r8t3v6");
  });

  it("refuses what is no page, without asking the site", async () => {
    for (const other of ["https://evil.example/issues/HAR-1", "a page"])
      await expect(pageIdFrom(session, other)).rejects.toThrow("Not the address of a page");
  });
});

describe("originFor", () => {
  it("uses http only for localhost", () => {
    expect(originFor("localhost:8787")).toBe("http://localhost:8787");
    expect(originFor("rolltop.example.com")).toBe("https://rolltop.example.com");
  });
});

describe("the version", () => {
  it("is what version and --version say, on a computer where nothing is set up", async () => {
    const env = { HOME: mkdtempSync(join(tmpdir(), "rolltop-version-")) };
    for (const asked of ["version", "--version"])
      expect(await runCli([asked], env), asked).toMatchObject({ code: 0, stdout: `${VERSION}\n`, stderr: "" });
  });
});

describe("state", () => {
  beforeEach(() => {
    process.env["XDG_CONFIG_HOME"] = mkdtempSync(join(tmpdir(), "rolltop-test-"));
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
    mkdirSync(join(dir, "rolltop-design"));
    writeFileSync(join(dir, "rolltop-design", "SKILL.md"), "someone else's");

    const first = installSkills(dir);
    expect(first.skipped).toEqual(["rolltop-design"]);
    expect(first.installed).toEqual(["rolltop-publish"]);
    expect(readFileSync(join(dir, "rolltop-design", "SKILL.md"), "utf8")).toBe("someone else's");

    expect(installSkills(dir).installed).toEqual(["rolltop-publish"]);
    expect(uninstallSkills(dir)).toEqual(["rolltop-publish"]);
    expect(existsSync(join(dir, "rolltop-publish"))).toBe(false);
    expect(existsSync(join(dir, "rolltop-design", "SKILL.md"))).toBe(true);
  });
});
