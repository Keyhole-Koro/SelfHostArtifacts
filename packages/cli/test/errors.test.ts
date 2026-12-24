import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { formatError } from "../src/error.ts";
import { cliFixture, type CliFixture } from "./cli-fixture.ts";

let f: CliFixture;
beforeEach(async () => {
  f = await cliFixture((_, url) => (url === "/api/v1/projects" ? { status: 503, json: { error: { code: "busy", message: "Try again later." } } } : undefined));
});
afterEach(() => f.close());

const config = () => join(f.profile, "config.json");
const state = () => join(f.profile, "state.json");
const key = () => join(f.profile, "key.pem");

describe("a mistake that can be expected", () => {
  it("is one plain line, or with --json one line of JSON, both on standard error", async () => {
    const good = [config(), key()].map((path) => [path, readFileSync(path, "utf8")] as const);
    const restore = () => good.forEach(([path, text]) => writeFileSync(path, text));
    const page = join(f.work, "page.html");
    writeFileSync(page, "<h1>Hi</h1>");
    const again = /as a new device\.$/;
    const cases: { args: string[]; damage?: [path: string, text: string]; code: string; says: string; then?: RegExp }[] = [
      { args: ["list", "--profile", "my profile"], code: "bad_profile", says: 'Profile names use letters, digits, - and _ only: "my profile"' },
      ...["{ broken", "null", "[]", '{"host": 5}', '{"host": "not a host"}'].map((text) => ({
        args: ["list"], damage: [config(), text] as [string, string], code: "damaged_file", says: `${config()} is damaged. Repair it, or delete it and run \`artifact setup --host <host>\`, `, then: again,
      })),
      { args: ["list"], damage: [key(), "broken"], code: "damaged_key", says: `${key()} is damaged: `, then: again },
      { args: ["publish", page], damage: [state(), "{ broken"], code: "damaged_file", says: `${state()} is damaged. Repair it, or delete it: `, then: /`artifact publish <file> --url <page>` notes that again\.$/ },
      { args: ["issue", "new", "T", "--project", "p", "--body-file", "/no/such/file.md"], code: "file_not_found", says: "--body-file: /no/such/file.md cannot be read." },
      { args: ["vault", "recover", "--recovery-key-file", "/no/such/key.txt"], code: "ENOENT", says: "ENOENT: no such file or directory, open '/no/such/key.txt'" },
      { args: ["list", "--limit", "x"], code: "bad_args", says: "--limit takes a number." },
      { args: ["projects"], code: "busy", says: "Try again later." },
    ];
    for (const { args, damage, code, says, then } of cases) {
      if (damage) writeFileSync(...damage);
      const [plain, json] = await Promise.all([f.run(args), f.run(["--json", ...args])]);
      restore();
      if (damage?.[0] === state()) writeFileSync(state(), '{"files":{}}');
      const message = plain.stderr.trimEnd();
      expect(message.slice(0, says.length)).toBe(says);
      expect(message.slice(says.length)).toMatch(then ?? /^$/);
      expect(message).not.toContain("\n");
      expect(plain).toMatchObject({ code: 1, stdout: "" });
      expect(json).toEqual({ code: 1, stdout: "", stderr: `${JSON.stringify({ error: { code, message } })}\n`, bytes: Buffer.alloc(0) });
    }
  });

  it("is also what the system says of a file that may not be read", async () => {
    chmodSync(config(), 0o000);
    const r = await f.run(["list"]);
    chmodSync(config(), 0o600);
    // Whoever is root may read it all the same.
    if (r.code) expect(r.stderr).toBe(`EACCES: permission denied, open '${config()}'\n`);
  });

  it("is not in JSON when the --json is one for the command after --", async () => {
    const r = await f.run(["vault", "use", "c", "n", "--run", "--", "curl", "--json"]);
    expect(r).toMatchObject({ code: 1, stdout: "" });
    expect(r.stderr).toMatch(/^A value cannot be piped into "curl"\.\n/);
  });
});

describe("a fault in the command itself", () => {
  it("still shows where it happened, and only its message with --json", () => {
    const fault = new TypeError("x is not iterable");
    expect(formatError(fault, false)).toBe(fault.stack);
    expect(formatError(fault, true)).toBe('{"error":{"code":"unexpected","message":"x is not iterable"}}');
  });
});
