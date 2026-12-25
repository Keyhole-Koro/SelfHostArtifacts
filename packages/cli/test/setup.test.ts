import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "@artifact/testing";
import { type Answer, type CliFixture, cliFixture } from "./cli-fixture.ts";

/** What the site answers a signed request, when it is not to accept the key; pairing it always approves, as dev2. */
let refusal: { status: number; json: unknown } | undefined;
/** How often it cannot say whether the owner has approved. */
let stumbles = 0;
const answer: Answer = (_, url) => {
  if (url === "/api/v1/devices/pair")
    return {
      json: {
        code: "ABCD",
        approve_url: "http://site.example/pair/ABCD",
        expires_at: new Date(Date.now() + 60_000).toISOString(),
      },
    };
  if (url.startsWith("/api/v1/devices/pair/")) {
    if (stumbles-- > 0) return { status: 502, text: "Bad gateway" };
    return { json: { status: "approved", device_id: "dev2" } };
  }
  return refusal ?? { json: { artifacts: [] } };
};
const refuse = (status: number, code: string, message: string) =>
  (refusal = { status, json: { error: { code, message } } });

let f: CliFixture;
let env: Record<string, string>;
const files = () => ["config.json", "key.pem"].map((name) => readFileSync(join(f.profile, name), "utf8"));
const registered = () =>
  existsSync(join(f.work, "claude.log")) ? readFileSync(join(f.work, "claude.log"), "utf8") : "";
const pairings = () => f.requests.filter((r) => r.startsWith("POST /api/v1/devices/pair"));

beforeEach(async () => {
  refusal = undefined;
  stumbles = 0;
  f = await cliFixture(answer);
  const config = JSON.parse(readFileSync(join(f.profile, "config.json"), "utf8")) as object;
  writeFileSync(
    join(f.profile, "config.json"),
    JSON.stringify({ ...config, vault_member_id: "member1", vault_public_key: "made-up" }),
  );
  mkdirSync(join(f.work, "bin"));
  writeFileSync(join(f.work, "bin", "claude"), `#!/bin/sh\necho "$@" >> "$HOME/claude.log"\n`);
  chmodSync(join(f.work, "bin", "claude"), 0o755);
  env = { PATH: `${join(f.work, "bin")}:/usr/bin:/bin` };
});
afterEach(() => f.close());

describe("artifact login", () => {
  it("waits on when the site cannot be asked for a moment", async () => {
    stumbles = 1;
    const r = await f.run(["login"]);
    expect(r).toMatchObject({ code: 0, stderr: "" });
    expect(r.stdout).toMatch(/\nWaiting for approval…\nApproved\. This computer can now publish to http:\S+\.\n$/);
  });
});

describe("artifact setup on a computer that is paired already", () => {
  it("keeps the pairing while the site accepts its key, and does the rest", async () => {
    const before = files();
    for (const args of [[], ["--host", `${f.origin}/`], ["--name", "desk"]]) {
      const r = await f.run(["setup", "--agent", "claude", ...args], { env });
      expect(r).toMatchObject({ code: 0, stderr: "" });
      expect(r.stdout).toContain(`✓ already paired with ${f.origin} as "laptop"\n`);
      expect(r.stdout.includes("It keeps that name.")).toBe(args[0] === "--name");
      expect(r.stdout).toContain('✓ claude: MCP server "artifact" registered');
    }
    expect(files()).toEqual(before);
    expect(pairings()).toEqual([]);
    expect(registered().match(/^mcp add /gm)).toHaveLength(3);
    expect(existsSync(join(f.work, ".claude", "skills", "selfhost-artifact-publish", "SKILL.md"))).toBe(true);
  });

  it("changes nothing when the site cannot say whether the key works", async () => {
    const before = files();
    refuse(401, "clock_skew", "The request timestamp is more than 5 minutes off. Check this computer's clock.");
    expect(await f.run(["setup", "--agent", "claude"], { env })).toMatchObject({
      code: 1,
      stderr: "The request timestamp is more than 5 minutes off. Check this computer's clock.\n",
    });
    refuse(500, "internal", "Something went wrong.");
    expect(await f.run(["setup", "--agent", "claude"], { env })).toMatchObject({
      code: 1,
      stderr: "Something went wrong.\n",
    });
    expect(files()).toEqual(before);
    expect(pairings()).toEqual([]);
    expect(registered()).toBe("");
  });

  it("pairs again when the site does not know the key any more, when the key is damaged, or for another site", async () => {
    refuse(401, "unknown_device", "This device is not registered or was revoked. Run `artifact login` again.");
    expect(await f.run(["setup", "--agent", "claude"], { env })).toMatchObject({ code: 0, stderr: "" });
    expect(JSON.parse(files()[0]!)).toMatchObject({ device_id: "dev2" });
    const other = f.origin.replace("http://127.0.0.1", "localhost");
    refusal = undefined;
    expect(await f.run(["setup", "--agent", "claude", "--host", other], { env })).toMatchObject({
      code: 0,
      stderr: "",
    });
    expect(JSON.parse(files()[0]!)).toMatchObject({ host: other });
    writeFileSync(join(f.profile, "key.pem"), "damaged");
    expect(await f.run(["setup", "--agent", "claude"], { env })).toMatchObject({ code: 0, stderr: "" });
    expect(files()[1]).toMatch(/^-----BEGIN PRIVATE KEY-----/);
    expect(pairings()).toHaveLength(3);
  });
});
