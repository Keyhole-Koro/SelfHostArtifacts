import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DesignResponse } from "@artifact/shared";
import { afterEach, beforeEach, describe, expect, it } from "@artifact/testing";
import { formatInstructions, instructionsFor } from "../src/pages/design.ts";
import { type CliFixture, cliFixture, useProfile } from "./cli-fixture.ts";
import { agent } from "./mcp-fixture.ts";

/** A site that takes any page, and answers GET /api/v1/design with `answer` (undefined: an older one, which sends you to sign in). */
let f: CliFixture;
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
const PUBLISHED = "c".repeat(16);

beforeEach(async () => {
  answer = { pages: [], left_out: [] };
  asked = [];
  f = await cliFixture((method, url) => {
    const published = (version: number) => ({ id: PUBLISHED, url: `${f.origin}/a/${PUBLISHED}`, version });
    if (url.startsWith("/api/v1/design")) {
      if (!answer) return { location: `/auth/login?next=${encodeURIComponent(url)}` };
      asked.push(new URL(url, f.origin).searchParams.get("project") ?? "");
      return { json: answer };
    }
    if (url.startsWith("/auth/login")) return { text: "<!doctype html><title>Sign in</title>" };
    if (url === "/api/v1/blobs/check") return { json: { missing: [] } };
    if (url === "/api/v1/artifacts") return { status: 201, json: published(1) };
    if (method === "PUT") return { json: published(2) };
    if (url === `/api/v1/artifacts/${PUBLISHED}`)
      return { json: { ...published(1), title: "Page", project: "Deck", allow_connect: [], versions: [] } };
    return { status: 404, text: "404 Not Found" };
  });
  useProfile(f);
  process.env["ARTIFACT_PROJECT"] = "Deck";
});

afterEach(() => {
  delete process.env["ARTIFACT_PROJECT"];
  return f.close();
});

function file(name = "page.html"): string {
  const path = join(mkdtempSync(join(f.work, "page-")), name);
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
