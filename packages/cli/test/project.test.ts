import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "@artifact/testing";
import { detectProject, repoNameFromRemote } from "../src/project.ts";
import { type CliFixture, cliFixture } from "./cli-fixture.ts";

const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { stdio: "ignore" });
const NO_ENV = {};

describe("project of a new page", () => {
  it("reads the repository name from the usual remote URLs", () => {
    expect(repoNameFromRemote("git@github.com:example/Harbor.git")).toBe("Harbor");
    expect(repoNameFromRemote("https://github.com/Keyhole-Koro/SelfHostArtifacts")).toBe("SelfHostArtifacts");
    expect(repoNameFromRemote("https://github.com/Owner/repo.git/")).toBe("repo");
    expect(repoNameFromRemote("ssh://git@host:2222/srv/git/tool.git")).toBe("tool");
    expect(repoNameFromRemote(undefined)).toBeUndefined();
  });

  it("uses the origin remote, also from a subfolder and from a worktree in another folder", () => {
    const base = mkdtempSync(join(tmpdir(), "artifact-project-"));
    const repo = join(base, "local-name");
    mkdirSync(join(repo, "sub"), { recursive: true });
    git(repo, "init", "-q");
    git(repo, "remote", "add", "origin", "git@github.com:Owner/RealName.git");
    expect(detectProject(repo, NO_ENV)).toBe("RealName");
    expect(detectProject(join(repo, "sub"), NO_ENV)).toBe("RealName");

    git(repo, "-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "init");
    const worktree = join(base, "RealName-feature");
    git(repo, "worktree", "add", "-q", worktree);
    expect(detectProject(worktree, NO_ENV)).toBe("RealName");
  });

  it("without a remote, names it after the main checkout's folder", () => {
    const base = mkdtempSync(join(tmpdir(), "artifact-project-"));
    const repo = join(base, "notes");
    mkdirSync(repo);
    git(repo, "init", "-q");
    git(repo, "-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "init");
    expect(detectProject(repo, NO_ENV)).toBe("notes");
    const worktree = join(base, "notes-wt");
    git(repo, "worktree", "add", "-q", worktree);
    expect(detectProject(worktree, NO_ENV)).toBe("notes");
  });

  it("has none outside a repository, and ARTIFACT_PROJECT overrides", () => {
    const plain = mkdtempSync(join(tmpdir(), "artifact-project-plain-"));
    expect(detectProject(plain, NO_ENV)).toBeUndefined();
    expect(detectProject(plain, { ARTIFACT_PROJECT: "Chosen" })).toBe("Chosen");
    expect(detectProject(plain, { ARTIFACT_PROJECT: "" })).toBeUndefined();
  });
});

describe("the project that a publish names", () => {
  const ID = "x7k2m9q4p1r8t3v6";
  /** What the site answers a publish with, beside the address and the version; and where the page was before. */
  let answered: { project?: string | null };
  let before: string | null;
  let f: CliFixture;
  let file: string;

  beforeEach(async () => {
    let version = 0;
    before = null;
    f = await cliFixture((method, url) => {
      if (url === "/api/v1/blobs/check") return { json: { missing: [] } };
      if (method !== "GET") return { json: { id: ID, url: `${f.origin}/a/${ID}`, version: ++version, ...answered } };
      return { json: { id: ID, url: `${f.origin}/a/${ID}`, title: "Tides", project: before, version } };
    });
    file = join(f.work, "page.html");
    writeFileSync(file, "<title>Tides</title>");
  });
  afterEach(() => f.close());
  const said = async (...args: string[]) =>
    /private(.*)\)$/.exec((await f.run(["publish", file, ...args])).stdout.trim())?.[1];

  it("is the one the page is in, as the site spells it, whatever was asked for", async () => {
    answered = { project: "Harbor" };
    expect(await said("--project", "harbor")).toBe(", in Harbor");
    before = "Harbor";
    answered = { project: null };
    expect(await said()).toBe("");
  });

  it("is the one asked for, or the one it was in, on a site that does not tell", async () => {
    answered = {};
    expect(await said("--project", "harbor")).toBe(", in harbor");
    before = "Harbor";
    expect(await said()).toBe(", in Harbor");
  });
});
