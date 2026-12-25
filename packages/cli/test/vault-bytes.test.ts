import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "@artifact/testing";
import { envfile } from "../src/vault/destinations/envfile.ts";
import { vaultImport } from "../src/vault/import.ts";
import { vaultPush } from "../src/vault/push.ts";
import { vaultPut } from "../src/vault/secrets.ts";
import { vaultUse } from "../src/vault/use.ts";
import { agent } from "./mcp-fixture.ts";
import { COLLECTION, type Fixture, vaultFixture } from "./vault-fixture.ts";

/** Values that a detour through text would change: a byte order mark is dropped, and what is not UTF-8 becomes U+FFFD. */
const VALUES: Record<string, Uint8Array> = {
  "text with a byte order mark": new Uint8Array([0xef, 0xbb, 0xbf, 0x61, 0x62, 0x63]),
  "bytes that are no text": new Uint8Array([0x30, 0x82, 0xff, 0xfe, 0x00, 0xc3, 0x28, 0x0d, 0x0a]),
};
const BINARY = VALUES["bytes that are no text"]!;

let f: Fixture;
const originalPath = process.env["PATH"];
/** What is in the vault now, as it comes out into a file. */
async function stored(name: string): Promise<Uint8Array> {
  const out = join(f.work, `${name}.out`);
  await vaultUse(COLLECTION, name, { file: out });
  return new Uint8Array(readFileSync(out));
}

beforeEach(async () => {
  f = await vaultFixture();
  process.env["PATH"] = `${f.bin}:${originalPath}`;
});
afterEach(async () => {
  process.env["PATH"] = originalPath;
  await f.close();
});

for (const [what, value] of Object.entries(VALUES))
  describe(what, () => {
    it("comes out of the vault as it was put in: into a file, and through --reveal and --stdin", async () => {
      await f.put("KEY", value);
      expect(await stored("KEY")).toEqual(value);
      expect(new Uint8Array((await f.run(["vault", "use", COLLECTION, "KEY", "--reveal"])).bytes)).toEqual(value);
      expect(await f.run(["vault", "put", COLLECTION, "PIPED", "--stdin"], { input: value })).toMatchObject({
        code: 0,
        stderr: "",
      });
      expect(await stored("PIPED")).toEqual(value);
      writeFileSync(join(f.work, "value"), value);
      await vaultPut(COLLECTION, "FROM_FILE", { file: join(f.work, "value") });
      expect(await stored("FROM_FILE")).toEqual(value);
    });

    it("is imported from Secret Manager as it is there", async () => {
      // gcloud prints a value as text, unless it is asked for what the API answered.
      writeFileSync(join(f.work, "as-text"), new TextDecoder("utf-8", { ignoreBOM: true }).decode(value));
      f.fake(
        "gcloud",
        `case "$*" in
"secrets versions describe "*) echo projects/1/secrets/x/versions/4;;
"secrets versions access 4 --secret x --project proj-123456 --format=json[private](payload.data)") echo '{"payload": {"data": "${Buffer.from(value).toString("base64url")}"}}';;
"secrets versions access "*) cat "${f.work}/as-text";;
*) exit 2;;
esac`,
      );
      expect(await vaultImport(COLLECTION, "TAKEN", "gcp://proj-123456/x")).toMatchObject({
        version: 1,
        bytes: value.length,
      });
      expect(await stored("TAKEN")).toEqual(value);
    });
  });

describe("a value that is no text", () => {
  it("is not imported when gcloud does not say it in base64", async () => {
    f.fake("gcloud", 'if [ "$3" = describe ]; then echo projects/1/secrets/x/versions/4; else printf abcd1234; fi');
    await expect(vaultImport(COLLECTION, "TAKEN", "gcp://proj-123456/x")).rejects.toThrow(
      /^gcloud did not give the value of x in the form asked for .* nothing was imported\.$/,
    );
    expect(f.requests.filter((r) => !r.startsWith("GET "))).toEqual([]);
  });

  it("is refused where only text can go, before anything is sent there", async () => {
    await f.put("KEY", BINARY);
    const sent = join(f.work, "sent");
    for (const tool of ["wrangler", "circleci", "gh"])
      f.fake(tool, `cat > "${sent}"; [ "$2" = list ] && echo '[]'; exit 0`);
    const envFile = join(f.work, ".env");
    f.serverTarget("KEY", "wrangler://site/KEY");
    f.serverTarget("KEY", "circleci://0a1b2c3d-1111-4222-8333-444455556666/ctx/KEY");
    process.env["CIRCLECI_TOKEN"] = "made-up";
    process.env["CIRCLECI_API_BASE"] = "http://127.0.0.1:9";
    try {
      const { items } = await vaultPush(COLLECTION, { name: "KEY" });
      expect(items.map((i) => [i.action, i.detail.split(".")[0]])).toEqual([
        ["failed", "This value is not UTF-8 text, and wrangler takes only text"],
        ["failed", "This value is not UTF-8 text, and CircleCI takes only text"],
      ]);
    } finally {
      delete process.env["CIRCLECI_TOKEN"];
      delete process.env["CIRCLECI_API_BASE"];
    }
    await expect(envfile.deliver({ kind: "envfile", path: envFile, key: "KEY" }, BINARY)).rejects.toThrow(
      "an env file takes only text",
    );
    await expect(
      vaultUse(COLLECTION, "KEY", { command: ["wrangler", "secret", "put", "KEY", "--name", "site"] }),
    ).rejects.toThrow(
      "wrangler takes only text. `artifact vault use <collection> <name> --out <file>` writes it as it is.",
    );
    expect(await f.run(["vault", "use", COLLECTION, "KEY", "--reveal", "--json"])).toMatchObject({
      code: 1,
      stdout: "",
    });
    expect([sent, envFile].filter(existsSync)).toEqual([]);

    await vaultUse(COLLECTION, "KEY", { command: ["gh", "secret", "set", "KEY", "--repo", "o/r"] });
    expect(new Uint8Array(readFileSync(sent))).toEqual(BINARY);
  });
});

describe("a value has one place that it comes from, and one that it goes to", () => {
  const refused = async (args: string[], says: string) =>
    expect(await f.run(["vault", ...args], { input: "from-stdin" }), args.join(" ")).toMatchObject({
      code: 1,
      stdout: "",
      stderr: `${says}\n`,
    });

  it("so that none is left out without a word", async () => {
    const [from, out] = [join(f.work, "value"), join(f.work, "out")];
    writeFileSync(from, "from-file");
    const put = ["put", COLLECTION, "KEY"];
    await refused([...put, "--from", from, "--generate"], "Give only one of --from and --generate.");
    await refused([...put, "--generate", "--stdin"], "Give only one of --generate and --stdin.");
    await refused(
      [...put, "--from", from, "--generate", "--stdin"],
      "Give only one of --from, --generate and --stdin.",
    );
    await refused(
      [...put, "--stdin", "--bytes", "64"],
      "--bytes goes with --generate: it says how many random bytes to make.",
    );
    const { call } = await agent();
    const both = { collection: COLLECTION, name: "KEY", file_path: from, generate: true };
    expect(await call("vault_put", both)).toMatch(/^ERROR Pass either file_path .* or generate: true\. /);

    const use = ["use", COLLECTION, "KEY"];
    await refused([...use, "--out", out, "--reveal"], "Give only one of --out and --reveal.");
    await refused(
      [...use, "--out", out, "--run", "--", "gh", "secret", "set", "KEY"],
      "Give only one of --out and --run.",
    );
    expect(f.requests).toEqual([]);
    expect(existsSync(out)).toBe(false);
  });
});

describe("a text", () => {
  it("is stored without the newline that an editor or echo puts at its end", async () => {
    writeFileSync(join(f.work, "text"), "abc\r\n");
    await vaultPut(COLLECTION, "TEXT", { file: join(f.work, "text") });
    expect(new TextDecoder().decode(await stored("TEXT"))).toBe("abc");
    await f.run(["vault", "put", COLLECTION, "TEXT", "--stdin"], { input: "abc\n" });
    expect(new TextDecoder().decode(await stored("TEXT"))).toBe("abc");
  });
});
