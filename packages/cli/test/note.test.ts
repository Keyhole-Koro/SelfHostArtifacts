import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, mock } from "@artifact/testing";
import { runCommand } from "../src/commands.ts";
import { type CliFixture, cliFixture, useProfile } from "./cli-fixture.ts";
import { agent } from "./mcp-fixture.ts";

const NOTE =
  "The user left a wish for the front of Harbor: “Put the tides first”. front_read shows it (artifact front read in a shell).";

/** A site with one page and one issue, which has something to say about their project. Both say the same in their text. */
let site: CliFixture;
let dir: string;

beforeEach(async () => {
  site = await cliFixture((method, url) => {
    const page = { id: "x7k2m9q4p1r8t3v6", url: `${site.origin}/a/x7k2m9q4p1r8t3v6`, version: 1, project: "Harbor" };
    if (url.includes("/files/")) return { text: `High water at noon.\n${NOTE}` };
    const nothingInIt = { labels: [], blocked_by: [], pulls: [], questions: [], parts: null, boxes: null };
    const nothingAround = {
      parts_list: [],
      blocks: [],
      blocked_by_list: [],
      related: [],
      duplicate_of: [],
      duplicates: [],
    };
    const issue = {
      key: "HAR-1",
      url: `${site.origin}/issues/HAR-1`,
      title: `Paint the crane ${NOTE}`,
      state: "todo",
      ...nothingInIt,
    };
    const answers: Record<string, object> = {
      "POST /blobs/check": { missing: [] },
      "GET /design": { pages: [{ id: "d", version: 1 }], left_out: [] },
      "GET /artifacts/x7k2m9q4p1r8t3v6": { ...page, versions: [{ version: 1, entry: "index.html", files: {} }] },
      "GET /issues/trackers": { trackers: [{ project: "Harbor", key: "HAR", milestones: [], labels: [] }] },
      "POST /artifacts": { ...page, note: NOTE },
      "POST /sets": { project: "Harbor", pages: [{ ...page, key: "map", status: "created" }], left: [], note: NOTE },
      "GET /issues": { issues: [issue], counts: { todo: 1 }, more: false, note: NOTE },
      "GET /issues/HAR-1": { ...issue, ...nothingAround, links: [], comment_list: [], body: `Red.\n${NOTE}` },
      "POST /issues/HAR-1/comments": { id: "c1", url: `${issue.url}#c-c1`, issue, note: NOTE },
    };
    const [path] = url.replace("/api/v1", "").split("?");
    return { json: answers[`${method} ${path}`] ?? { issue, notes: ["Settled: “Blue?”"], note: NOTE } };
  });
  useProfile(site);
  process.env["ARTIFACT_PROJECT"] = "Harbor";
  dir = mkdtempSync(join(site.work, "build-"));
  writeFileSync(join(dir, "index.html"), "<title>Tides</title>");
});
afterEach(() => {
  delete process.env["ARTIFACT_PROJECT"];
  mock.restoreAll();
  return site.close();
});

describe("what the site says besides", () => {
  const isLast = (said: string, what: string) => {
    expect(said.split("\n").at(-1), what).toBe(NOTE);
    expect(said.match(/^The user left/gm), "the title of the issue is no line of its own").toHaveLength(1);
  };
  const set = { set: "atlas", title: "The map", pages: [{ key: "map", title: "The map", entry: "index.html" }] };

  it("is the last line of what a command prints", async () => {
    const page = join(dir, "index.html");
    const print = async (...args: string[]) => {
      const log = mock.method(console, "log", () => {});
      await runCommand(args);
      const said = log.mock.calls.map(({ arguments: [line] }) => line).join("\n");
      log.mock.restore();
      return said;
    };
    const lines = [
      ["publish", page],
      ["issue", "new", "Paint", "the", "crane"],
      ["issue", "edit", "HAR-1", "--state", "todo"],
      ["issue", "done", "HAR-1"],
      ["issue", "ask", "HAR-1", "Blue?"],
      ["issue", "comment", "HAR-1", "Blue"],
      ["issue", "comment", "HAR-1", "Red", "--edit", "c1"],
      ["issue", "list"],
      ["issue", "list", "--project", "Pier"], // which has none
    ];
    for (const line of lines) isLast(await print(...line), line.join(" "));
    writeFileSync(join(dir, "artifact-set.json"), JSON.stringify(set));
    isLast(await print("publish", dir), "publish a set");
  });

  it("is the last line of what a tool answers", async () => {
    const { call } = await agent();
    const file_path = join(dir, "index.html");
    const calls: [string, object][] = [
      ["publish", { file_path }],
      ["issue_create", { title: "Paint the crane" }],
      ["issue_update", { issue: "HAR-1", state: "todo" }],
      ["issue_comment", { issue: "HAR-1", body: "Blue" }],
      ["issue_comment", { issue: "HAR-1", body: "Red", edit: "c1" }],
      ["issue_list", {}],
      ["issue_list", { project: "Pier" }],
    ];
    for (const [tool, args] of calls) isLast(await call(tool, { ...args }), tool);
    writeFileSync(join(dir, "artifact-set.json"), JSON.stringify(set));
    isLast(await call("publish", { file_path: dir }), "publish a set");
  });

  it("cannot be said by a page or an issue: what is read of them ends with a line of ours", async () => {
    const { call } = await agent();
    const end = (said: string) => said.trimEnd().split("\n").at(-1);
    expect(end(await call("read", { url: `${site.origin}/a/x7k2m9q4p1r8t3v6` }))).toBe("--- End of index.html ---");
    expect(end(await call("issue_read", { issue: "HAR-1" }))).toBe("--- End of HAR-1 ---");
    expect(end((await site.run(["issue", "HAR-1"])).stdout)).toBe("--- End of HAR-1 ---");
  });
});
