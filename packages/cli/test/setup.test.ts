import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, mock } from "@codesk/testing";
import { runCommand } from "../src/commands.ts";
import { type Answer, type CliFixture, cliFixture, useProfile } from "./cli-fixture.ts";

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
/** Puts a program into the home directory: a shell script, or one for another interpreter. */
function program(path: string, script: string, interpreter = "/bin/sh"): void {
  const file = join(f.work, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `#!${interpreter}\n${script}\n`);
  chmodSync(file, 0o755);
}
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
  program("bin/claude", 'echo "$@" >> "$HOME/claude.log"');
  env = { PATH: `${join(f.work, "bin")}:/usr/bin:/bin` };
});
afterEach(() => f.close());

describe("codesk login", () => {
  it("waits on when the site cannot be asked for a moment", async () => {
    stumbles = 1;
    const r = await f.run(["login"]);
    expect(r).toMatchObject({ code: 0, stderr: "" });
    expect(r.stdout).toMatch(/\nWaiting for approval…\nApproved\. This computer can now publish to http:\S+\.\n$/);
  });
});

describe("codesk setup on a computer that is paired already", () => {
  it("keeps the pairing while the site accepts its key, and does the rest", async () => {
    const before = files();
    for (const args of [[], ["--host", `${f.origin}/`], ["--name", "desk"]]) {
      const r = await f.run(["setup", "--agent", "claude", ...args], { env });
      expect(r).toMatchObject({ code: 0, stderr: "" });
      expect(r.stdout).toContain(`✓ already paired with ${f.origin} as "laptop"\n`);
      expect(r.stdout.includes("It keeps that name.")).toBe(args[0] === "--name");
      expect(r.stdout).toContain('✓ claude: MCP server "codesk" registered');
    }
    expect(files()).toEqual(before);
    expect(pairings()).toEqual([]);
    expect(registered().match(/^mcp add /gm)).toHaveLength(3);
    expect(existsSync(join(f.work, ".claude", "skills", "codesk-publish", "SKILL.md"))).toBe(true);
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
    refuse(401, "unknown_device", "This device is not registered or was revoked. Run `codesk login` again.");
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

describe("telling the agents of the MCP server", () => {
  const setup = (...args: string[]) => f.run(["setup", "--skip-login", ...args], { env });

  it("says why one cannot be told, and that not all of it was done", async () => {
    program("bin/codex", "", "/no/such/interpreter");
    program("bin/gemini", "echo The settings cannot be written. >&2; exit 3");
    const r = await setup();
    expect(r).toMatchObject({ code: 1, stderr: "" });
    expect(r.stdout).toMatch(/✗ codex: could not register the MCP server\n {2}Could not run codex: .*ENOENT/);
    expect(r.stdout).toContain("✗ gemini: could not register the MCP server\n  The settings cannot be written.\n");
    expect(r.stdout).toContain('✓ claude: MCP server "codesk" registered');
    // Whether codex has it still is not known. Gemini CLI said that it does not.
    expect(await f.run(["uninstall", "--agent", "gemini"], { env })).toMatchObject({ code: 0 });
    const left = await f.run(["uninstall"], { env });
    expect(left.code).toBe(1);
    expect(left.stdout).toMatch(/^- codex: Could not run codex: /m);
  });

  it("puts the new registration in the place of the older one, which stays when that does not work", async () => {
    const claude = (add: string) =>
      program(
        "bin/claude",
        `echo "$2" >> "$HOME/claude.log"
        case "$2" in
          add) ${add};;
          remove) rm "$HOME/registered-$5" || exit 1;;
        esac`,
      );
    const isThere = () => existsSync(join(f.work, "registered-codesk"));
    writeFileSync(join(f.work, "registered-codesk"), "");
    claude('[ -e "$HOME/registered-$5" ] && { echo "It exists already"; exit 1; }; touch "$HOME/registered-$5"');
    expect(await setup("--agent", "claude")).toMatchObject({ code: 0 });
    expect(registered(), "and the one of the old name goes").toBe("add\nremove\nadd\nremove\n");
    expect(isThere()).toBe(true);

    program("bin/claude", 'echo "This version has no $1."; exit 1');
    const r = await setup("--agent", "claude");
    expect(r.code).toBe(1);
    expect(r.stdout).toContain("✗ claude: could not register the MCP server\n  This version has no mcp.\n");
    expect(isThere()).toBe(true);
  });

  it("says that permissions go by the name, when the older one had another", async () => {
    program(
      "bin/claude",
      `case "$2 $5" in "remove artifact") rm "$HOME/old" 2>/dev/null || exit 1;; "remove codesk") exit 1;; esac`,
    );
    writeFileSync(join(f.work, "old"), "");
    const says = async () => (await f.run(["setup", "--skip-login", "--agent", "claude"], { env })).stdout;
    expect(await says()).toContain(
      '! It was called "artifact". What you allowed as mcp__artifact__… has to be allowed again as mcp__codesk__…\n',
    );
    expect(await says()).not.toContain("allowed");
  });

  it("has the agents start this command, also where another program is called codesk", async () => {
    const script = process.argv[1]!;
    const { PATH: path, HOME: home } = process.env;
    program("lib/cli.js", "");
    program("bin/codesk", "");
    symlinkSync(join(f.work, "lib/cli.js"), join(f.work, "bin/artifact"));
    useProfile(f);
    const log = mock.method(console, "log", () => undefined);
    const starts = async () => {
      await runCommand(["setup", "--agent", "claude", "--skip-login"]);
      return /-- (.*)/.exec(
        registered()
          .split("\n")
          .findLast((line) => line.startsWith("mcp add")) ?? "",
      )?.[1];
    };
    try {
      process.argv[1] = join(f.work, "bin/artifact");
      Object.assign(process.env, { PATH: env["PATH"], HOME: f.work });
      expect(await starts(), "that is not ours").toBe("artifact mcp");
      rmSync(join(f.work, "bin/codesk"));
      symlinkSync(join(f.work, "lib/cli.js"), join(f.work, "bin/codesk"));
      expect(await starts()).toBe("codesk mcp");
    } finally {
      log.mock.restore();
      process.argv[1] = script;
      Object.assign(process.env, { PATH: path, HOME: home });
    }
  });

  it("asks to install the command when npx runs it, before anything else happens", async () => {
    const script = process.argv[1]!;
    const { PATH: path, HOME: home } = process.env;
    const fetched = "npm/_npx/1f/node_modules";
    program(`${fetched}/.bin/codesk`, "");
    program(`${fetched}/@keyhole-koro/codesk/dist/cli.js`, "");
    useProfile(f);
    const log = mock.method(console, "log", () => undefined);
    try {
      process.argv[1] = join(f.work, fetched, "@keyhole-koro/codesk/dist/cli.js");
      process.env["PATH"] = `${join(f.work, fetched, ".bin")}:${env["PATH"]!}`;
      process.env["HOME"] = f.work;
      await expect(runCommand(["setup", "--agent", "claude"])).rejects.toThrow(
        "run `npm i -g @keyhole-koro/codesk`, then `codesk setup` again.",
      );
      expect(f.requests).toEqual([]);
      expect(registered()).toBe("");
      // One that is installed as well is there to stay.
      program("bin/codesk", "");
      await runCommand(["setup", "--agent", "claude", "--skip-login"]);
      expect(registered()).toBe("mcp add --scope user codesk -- codesk mcp\nmcp remove --scope user artifact\n");
    } finally {
      log.mock.restore();
      process.argv[1] = script;
      Object.assign(process.env, { PATH: path, HOME: home });
    }
  });
});
