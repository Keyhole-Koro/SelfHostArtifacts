import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "@artifact/testing";
import { issues } from "../src/issues/list.ts";
import { activity } from "../src/pages/activity.ts";
import { instructionsFor } from "../src/pages/design.ts";
import { list } from "../src/pages/list.ts";
import { read } from "../src/pages/read.ts";
import { search } from "../src/pages/search.ts";
import { type CliFixture, cliFixture } from "./cli-fixture.ts";

/** The server refuses a request whose signature is not over the address that arrived, as the Worker does. */
let f: CliFixture;
beforeEach(async () => {
  f = await cliFixture((_, url) => {
    if (url.includes("/files/")) return { text: "<h1>Hi</h1>" };
    if (url.startsWith("/api/v1/artifacts/"))
      return { json: { version: 1, versions: [{ version: 1, entry: "index.html", files: {} }] } };
    return { json: { results: [], artifacts: [], items: [], pages: [], issues: [] } };
  });
  process.env["XDG_CONFIG_HOME"] = join(f.work, "config");
  process.env["ARTIFACT_KEYRING"] = "file";
  delete process.env["ARTIFACT_PROFILE"];
});
afterEach(() => f.close());

describe("a signed request", () => {
  it("is signed as it is sent, whatever stands in its address", async () => {
    for (const words of ["don't", "a+b & c?d#e", "(x)*!~", "100%", '日本語 "q"', "<b>|^`{}\\"]) {
      await search.run({ query: words });
      const sent = new URL(f.requests.at(-1)!.split(" ")[1]!, f.origin);
      expect(sent.searchParams.get("q")).toBe(words);
    }
    await list.run({ limit: 5, project: "Ann's notes", label: "it's" });
    await activity.run({ project: "Ann's notes" });
    await instructionsFor("Ann's notes");
    await issues({ project: null });
    await issues({ project: "Ann's notes", text: "don't" });
  });

  it("reads a file of a page by the path a person writes, and nothing outside the page", async () => {
    const page = `${f.origin}/a/x7k2m9q4p1r8t3v6`;
    expect((await read.run({ url: page, path: "./my notes/a+b@1~.html" })).text).toBe("<h1>Hi</h1>");
    expect(f.requests.at(-1)).toBe("GET /api/v1/artifacts/x7k2m9q4p1r8t3v6/files/my%20notes/a%2Bb%401~.html?version=1");
    const before = f.requests.length;
    await expect(read.run({ url: page, path: "../../../projects" })).rejects.toThrow(
      '"../../../projects" is not a file of the page',
    );
    expect(f.requests.slice(before).filter((r) => !r.endsWith("x7k2m9q4p1r8t3v6"))).toEqual([]);
  });
});
