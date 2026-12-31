import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "@codesk/testing";
import { agent } from "./mcp-fixture.ts";

/** The tools an agent sees. One that is added to a folder's commands.ts, or removed there, is so here too. */
const TOOLS = [
  "design",
  "publish",
  "read",
  "list",
  "labels",
  "activity",
  "comments",
  "comment",
  "search",
  "move",
  "delete",
  "vault_list",
  "vault_create",
  "vault_put",
  "vault_use",
  "vault_devices",
  "vault_grant",
  "vault_destroy",
  "vault_status",
  "vault_target",
  "vault_push",
  "secret_share",
  "secret_request",
  "secret_status",
  "secret_send",
  "secret_delete",
  "issue_list",
  "issue_read",
  "issue_next",
  "issue_create",
  "issue_update",
  "issue_comment",
  "issue_milestone",
  "sprint_read",
  "sprint_plan",
  "front_read",
  "front_change",
];

beforeEach(() => {
  // An empty config directory: nobody is logged in, and the real profile and the OS keyring stay untouched.
  process.env["XDG_CONFIG_HOME"] = mkdtempSync(join(tmpdir(), "codesk-mcp-test-"));
  process.env["CODESK_KEYRING"] = "file";
});

describe("MCP server", () => {
  it("lists every tool, each with an object input schema", async () => {
    const { client } = await agent();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...TOOLS].sort());
    for (const { name, inputSchema } of tools)
      expect(inputSchema, name).toMatchObject({ type: "object", additionalProperties: false });
    expect(tools.find((t) => t.name === "publish")?.inputSchema.required).toEqual(["file_path"]);
  });

  it("refuses an argument that a tool does not have, and names it, before anything is done", async () => {
    const { call } = await agent();
    const fold = { base: 0, step: [{ fold: ["left"] }], wish: 1, what: "Folds the pages" };
    expect(await call("front_change", fold)).toMatch(/^ERROR .* for tool front_change: Unrecognized key: "step"$/);
    const links = [{ url: "https://harbor.example", name: "The harbour" }];
    expect(await call("issue_update", { issue: "HAR-1", links })).toMatch(/Unrecognized key: "name" at links\[0\]$/);
    const edits = [{ old: "1", new: "2", all: true }];
    expect(await call("issue_update", { issue: "HAR-1", edits })).toMatch(/Unrecognized key: "all" at edits\[0\]$/);
  });

  it("answers a call before login with a tool error that tells the agent what to do", async () => {
    const { client } = await agent();
    const result = await client.callTool({ name: "list", arguments: {} });
    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ type: "text", text: expect.stringMatching(/^Not logged in\./) }]);
  });
});
