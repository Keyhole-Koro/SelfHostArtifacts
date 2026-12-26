import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "@artifact/testing";
import { formatError } from "../src/error.ts";
import { type CliFixture, cliFixture } from "./cli-fixture.ts";

/** A page that no pipe takes in one go. */
const LONG = "A line of a long page.\n".repeat(200_000);
const ID = "abcdefgh23456789";

let f: CliFixture;
beforeEach(async () => {
  f = await cliFixture((_, url) => {
    if (url === "/api/v1/projects")
      return { status: 503, json: { error: { code: "busy", message: "Try again later." } } };
    if (url === `/api/v1/artifacts/${ID}`)
      return { json: { id: ID, version: 1, versions: [{ version: 1, entry: "index.html" }] } };
    if (url.startsWith(`/api/v1/artifacts/${ID}/files/`)) return { text: LONG };
    return undefined;
  });
});
afterEach(() => f.close());

const config = () => join(f.profile, "config.json");
const state = () => join(f.profile, "state.json");
const key = () => join(f.profile, "key.pem");

describe("a mistake that can be expected", () => {
  it("is one plain line on standard error", async () => {
    const good = [config(), key()].map((path) => [path, readFileSync(path, "utf8")] as const);
    const restore = () => good.forEach(([path, text]) => writeFileSync(path, text));
    const page = join(f.work, "page.html");
    writeFileSync(page, "<h1>Hi</h1>");
    const again = /as a new device\.$/;
    const cases: { args: string[]; damage?: [path: string, text: string]; says: string; ends?: RegExp }[] = [
      {
        args: ["list", "--profile", "my profile"],
        says: 'Profile names use letters, digits, - and _ only: "my profile"',
      },
      ...["{ broken", "null", "[]", '{"host": 5}', '{"host": "not a host"}'].map((text) => ({
        args: ["list"],
        damage: [config(), text] as [string, string],
        says: `${config()} is damaged. Repair it, or delete it and run \`artifact setup --host <host>\`, `,
        ends: again,
      })),
      { args: ["list"], damage: [key(), "broken"], says: `${key()} is damaged: `, ends: again },
      {
        args: ["publish", page],
        damage: [state(), "{ broken"],
        says: `${state()} is damaged. Repair it, or delete it: `,
        ends: /`artifact publish <file> --url <page>` notes that again\.$/,
      },
      {
        args: ["issue", "new", "T", "--project", "p", "--body-file", "/no/such/file.md"],
        says: "--body-file takes a file, or - for what is piped in; /no/such/file.md cannot be read.",
      },
      {
        args: ["vault", "recover", "--recovery-key-file", "/no/such/key.txt"],
        says: "ENOENT: no such file or directory, open '/no/such/key.txt'",
      },
      { args: ["list", "--limit", "x"], says: "--limit takes a number." },
      { args: ["projects"], says: "Try again later." },
    ];
    for (const { args, damage, says, ends } of cases) {
      if (damage) writeFileSync(...damage);
      const plain = await f.run(args);
      restore();
      if (damage?.[0] === state()) writeFileSync(state(), '{"files":{}}');
      const message = plain.stderr.trimEnd();
      expect(message.slice(0, says.length)).toBe(says);
      expect(message.slice(says.length)).toMatch(ends ?? /^$/);
      expect(message).not.toContain("\n");
      expect(plain).toMatchObject({ code: 1, stdout: "" });
    }
  });

  it("is the same line with --json: programs that run the command show their user what is on standard error", async () => {
    expect(await f.run(["projects", "--json"])).toMatchObject({ code: 1, stdout: "", stderr: "Try again later.\n" });
  });

  it("is also what the system says of a file that may not be read", async () => {
    chmodSync(config(), 0o000);
    const r = await f.run(["list"]);
    chmodSync(config(), 0o600);
    // Whoever is root may read it all the same.
    if (r.code) expect(r.stderr).toBe(`EACCES: permission denied, open '${config()}'\n`);
  });
});

describe("output that is not read to its end", () => {
  it("is no fault: the command stops, as it has to before `| head`", async () => {
    expect((await f.run(["read", ID])).stdout.trimEnd()).toBe(LONG.trimEnd());
    const left = await f.run(["read", ID], { leavesAfter: 1 });
    expect(left).toMatchObject({ code: 0, stderr: "" });
    expect(left.bytes.length).toBeLessThan(LONG.length);
  });
});

describe("a fault in the command itself", () => {
  it("still shows where it happened", () => {
    const fault = new TypeError("x is not iterable");
    expect(formatError(fault)).toBe(fault.stack);
  });
});
