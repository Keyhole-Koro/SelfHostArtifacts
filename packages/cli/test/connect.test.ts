import { generateKeyPairSync } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HookSummary } from "@artifact/shared";
import { afterEach, beforeEach, describe, expect, it } from "@artifact/testing";
import { type ConnectOptions, connectRepository, formatConnected } from "../src/issues/connect.ts";
import { paths, saveConfig } from "../src/profile.ts";

/** A stand-in for the site, and one for gh: what gh is given stays in the folder `bin`. */
let server: Server;
let origin = "";
let hooks: HookSummary[];
/** How often the site is asked about its hooks before the owner says yes; "no": the owner says no. */
let yesAfter: number | "no";
let bin = "";
const PATH = process.env["PATH"];
const hook = (more: Partial<HookSummary> = {}): HookSummary => ({
  id: "h1",
  source: "o/deck",
  project: "Deck",
  url: `${origin}/hooks/github/h1`,
  approve_url: `${origin}/issues/settings#github`,
  last_at: null,
  last_result: null,
  ...more,
});
const sentTo = (name: string) =>
  existsSync(join(bin, name))
    ? (JSON.parse(readFileSync(join(bin, name), "utf8")) as Record<string, unknown>)
    : undefined;

/** What gh says: of the repository, and of the webhooks and links that GitHub has for it. */
function gh(answers: { permission?: string; hooks?: object[]; autolinks?: object[] } = {}) {
  const say = (x: unknown) => `cat <<'END'\n${JSON.stringify(x)}\nEND`;
  writeFileSync(
    join(bin, "gh"),
    `#!/bin/sh
echo "$*" >> "${bin}/args"
case "$*" in
  "repo view"*) ${say({ nameWithOwner: "o/deck", viewerPermission: answers.permission ?? "ADMIN" })}
;;
  *"/hooks --method POST"*) cat > "${bin}/hook" ;;
  *"/autolinks --method POST"*) cat > "${bin}/autolink" ;;
  *"/autolinks") ${say(answers.autolinks ?? [])}
;;
  *"/hooks?per_page=100") ${say(answers.hooks ?? [])}
;;
  *) echo "unexpected: $*" >&2; exit 1 ;;
esac
`,
  );
  chmodSync(join(bin, "gh"), 0o755);
}

beforeEach(async () => {
  process.env["XDG_CONFIG_HOME"] = mkdtempSync(join(tmpdir(), "artifact-connect-"));
  process.env["ARTIFACT_KEYRING"] = "file";
  process.env["ARTIFACT_PROJECT"] = "Deck";
  bin = mkdtempSync(join(tmpdir(), "artifact-connect-gh-"));
  process.env["PATH"] = `${bin}:${PATH}`;
  hooks = [];
  yesAfter = 2;
  let looks = 0;
  server = createServer(async (req, res) => {
    const parts: Buffer[] = [];
    for await (const part of req) parts.push(part as Buffer);
    const answer = (body: unknown, status = 200) => (
      (res.statusCode = status), res.setHeader("content-type", "application/json"), res.end(JSON.stringify(body))
    );
    if (req.url === "/api/v1/issues/trackers")
      return answer({
        trackers: [{ project: "Deck", key: "DEC", url: "", open: 1, deciding: 0, milestones: [], labels: [] }],
      });
    if (req.url !== "/api/v1/issues/hooks")
      return answer({ error: { code: "not_found", message: `There is no ${req.url}` } }, 404);
    const asked = hooks.find((h) => h.id === "h1");
    if (req.method === "POST") {
      if (!asked) hooks.push(hook(JSON.parse(Buffer.concat(parts).toString()) as Partial<HookSummary>));
      return answer(
        hooks.find((h) => h.id === "h1"),
        201,
      );
    }
    if (asked?.approve_url && yesAfter === "no" && ++looks > 1) hooks = [];
    else if (asked?.approve_url && typeof yesAfter === "number" && ++looks >= yesAfter)
      Object.assign(asked, { approve_url: null, secret: "s3cret" });
    // GitHub says hello once it has the webhook.
    if (asked && existsSync(join(bin, "hook")))
      Object.assign(asked, { last_at: "2026-12-24T01:00:00.000Z", last_result: "connected" });
    return answer({ hooks });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  origin = `http://${host}`;
  saveConfig({ host, device_id: "dev1" });
  mkdirSync(join(paths.key(), ".."), { recursive: true });
  writeFileSync(paths.key(), generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }));
  gh();
});

afterEach(() => {
  delete process.env["ARTIFACT_PROJECT"];
  process.env["PATH"] = PATH;
  rmSync(bin, { recursive: true, force: true });
  return new Promise<void>((done) => server.close(() => done()));
});

const said: string[] = [];
const connect = (o: ConnectOptions = {}) => (
  (said.length = 0),
  connectRepository({ browser: false, pollMs: 5, patienceMs: 2000, helloMs: 2000, ...o }, (line) => said.push(line))
);

describe("artifact issue connect", () => {
  it("asks, waits for the owner's yes, gives GitHub the webhook and hears its hello", async () => {
    const r = await connect();
    expect(said.join("\n")).toContain(`${origin}/issues/settings#github`);
    expect(r).toMatchObject({ repo: "o/deck", project: "Deck", made: true, last_result: "connected" });
    expect(sentTo("hook")).toEqual({
      name: "web",
      active: true,
      events: ["pull_request", "push"],
      config: { url: `${origin}/hooks/github/h1`, content_type: "json", insecure_ssl: "0", secret: "s3cret" },
    });
    // Whoever lists the processes of the computer does not see the secret.
    expect(readFileSync(join(bin, "args"), "utf8")).not.toContain("s3cret");
    expect(sentTo("autolink")).toBeUndefined();
    expect(formatConnected(r)).toMatch(
      /^Connected: pull requests of o\/deck move the issues of Deck\. Last heard from GitHub 2026-12-24 \d\d:00: connected\.\nPull requests from before today: `artifact issue sync`/,
    );
  });

  it("goes on where it was stopped: with the same request, or with the yes to it", async () => {
    yesAfter = 1e9;
    await expect(connect({ patienceMs: 30 })).rejects.toThrow(
      "The owner has not said yes yet. Run the same command again once they have",
    );
    expect(sentTo("hook")).toBeUndefined();
    Object.assign(hooks[0]!, { approve_url: null, secret: "s3cret" });
    expect(await connect()).toMatchObject({ made: true, last_result: "connected" });
    expect(said).toEqual([]);
    expect(hooks).toHaveLength(1);
  });

  it("does nothing when the repository is connected, and tells of a webhook that leads nowhere", async () => {
    hooks = [
      hook({
        id: "h0",
        url: `${origin}/hooks/github/h0`,
        approve_url: null,
        last_at: "2026-12-24T01:00:00.000Z",
        last_result: "o/deck#1 (open): DEC-1",
      }),
    ];
    gh({
      hooks: [
        { id: 6, active: true, config: { url: `${origin}/hooks/github/gone` } },
        { id: 7, active: true, config: { url: `${origin}/hooks/github/h0` } },
        { id: 8, active: true, config: { url: "https://elsewhere.example/x" } },
      ],
    });
    const r = await connect();
    expect(r).toMatchObject({
      made: false,
      last_result: "o/deck#1 (open): DEC-1",
      notes: [
        "GitHub also has a webhook that this site no longer listens to; you can delete it: https://github.com/o/deck/settings/hooks/6",
      ],
    });
    expect(formatConnected(r)).toContain("Connected already");
    expect(sentTo("hook")).toBeUndefined();
    expect(hooks).toHaveLength(1);
  });

  it("makes the keys links on GitHub when asked to, unless they lead somewhere already", async () => {
    hooks = [hook({ approve_url: null })];
    const connected = [{ id: 7, active: true, config: { url: `${origin}/hooks/github/h1` } }];
    gh({ hooks: connected, autolinks: [{ key_prefix: "JIRA-", url_template: "https://jira.example/<num>" }] });
    expect((await connect({ autolink: true })).notes).toEqual(["DEC-12 is now a link on GitHub."]);
    expect(sentTo("autolink")).toEqual({
      key_prefix: "DEC-",
      url_template: `${origin}/issues/DEC-<num>`,
      is_alphanumeric: false,
    });
    rmSync(join(bin, "autolink"));
    gh({ hooks: connected, autolinks: [{ key_prefix: "DEC-", url_template: "https://linear.app/x/issue/DEC-<num>" }] });
    expect((await connect({ autolink: true })).notes[0]).toContain(
      "On GitHub DEC-12 leads to https://linear.app/x/issue/DEC-<num>",
    );
    expect(sentTo("autolink")).toBeUndefined();
  });

  it("leaves GitHub alone when the owner says no, when gh may not, and when the project keeps no issues", async () => {
    yesAfter = "no";
    await expect(connect()).rejects.toThrow("The owner said no.");
    await expect(connect({ project: "Nonesuch" })).rejects.toThrow(
      "The project Nonesuch keeps no issues. These do: Deck (DEC, 1 open). Name one with --project.",
    );
    gh({ permission: "WRITE" });
    await expect(connect()).rejects.toThrow("Only an admin of o/deck can connect it");
    expect(sentTo("hook")).toBeUndefined();
  });
});
