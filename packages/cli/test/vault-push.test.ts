import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import type { VaultTarget } from "@artifact/shared";
import { afterEach, beforeEach, describe, expect, it } from "@artifact/testing";
import { utf8 } from "../src/bytes.ts";
import type { ArtifactError } from "../src/client.ts";
import { envfile } from "../src/vault/destinations/envfile.ts";
import { gcloudVersionOf, gcp } from "../src/vault/destinations/gcp.ts";
import { github } from "../src/vault/destinations/github.ts";
import { wrangler } from "../src/vault/destinations/wrangler.ts";
import { vaultImport } from "../src/vault/import.ts";
import { formatStatus } from "../src/vault/status.ts";

let work: string;
const originalPath = process.env["PATH"];

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), "artifact-push-test-"));
});
afterEach(() => {
  process.env["PATH"] = originalPath;
  delete process.env["ARTIFACT_GCLOUD"];
});

/** A fake command: a shell script in a temp bin directory. */
function fake(name: string, script: string): string {
  const bin = join(work, "bin");
  mkdirSync(bin, { recursive: true });
  const path = join(bin, name);
  writeFileSync(path, `#!/bin/sh\n${script}\n`);
  chmodSync(path, 0o755);
  return path;
}

/** What gcloud prints for --format=json[private](payload.data): the value in base64, and nothing else shows it as it is. Without [private] it also logs it. */
const payload = (file: string) =>
  `printf '{\\n  "payload": {\\n    "data": "%s"\\n  }\\n}\\n' "$(base64 < "${file}" | tr -d '\\n' | tr '+/' '-_')"`;

describe("env file lines", () => {
  let path: string;
  const read = () => readFileSync(path, "utf8");
  const put = (value: string, key = "API_KEY") => envfile.deliver({ kind: "envfile", path, key }, utf8(value));
  beforeEach(() => {
    path = join(work, ".env.local");
  });

  it("creates the file with mode 0600, replaces an existing line, and keeps the others", async () => {
    expect(await put("abc123")).toEqual({ verified: true, note: "file created" });
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(read()).toBe("API_KEY=abc123\n");
    writeFileSync(path, "# dev\nexport API_KEY=old\nOTHER=1\n");
    expect(await put("new")).toEqual({ verified: true });
    await put("x", "NEW_KEY");
    expect(read()).toBe("# dev\nAPI_KEY=new\nOTHER=1\nNEW_KEY=x\n");
  });

  it("holds a value as it is, which Node, dotenv and Docker read alike", async () => {
    for (const value of ["a\\b", 'say "hi"', "it's", "two words", "a\tb", "$HOME", "a=b", "\\"]) {
      expect(await put(value)).toMatchObject({ verified: true });
      expect(read()).toBe(`API_KEY=${value}\n`);
      expect(parseEnv(read())).toEqual({ API_KEY: value });
    }
  });

  it("refuses a value that they read differently, and says why without it", async () => {
    const refused = {
      "with line breaks": ["made\nup", "made\rup", "made\u2028up"],
      "with a # in it, where Node and dotenv end it": ["made#up", "made up # value"],
      "with white space at its start or end": [" made-up", "made-up\t", "made-up\u00a0"],
      "that begins with a quotation mark": ['"made-up"', "'made-up", "`made-up"],
    };
    for (const [why, values] of Object.entries(refused))
      for (const value of values)
        expect(await put(value).catch((e: ArtifactError) => [e.code, e.message])).toEqual([
          "bad_value",
          `An env file line cannot hold a value ${why}; use --out <file> instead.`,
        ]);
    expect(existsSync(path)).toBe(false);
  });

  it("replaces the last line of a key that is there twice, since that is the one that is read", async () => {
    writeFileSync(path, "API_KEY=first\n  API_KEY=second\nOTHER=1\n");
    expect((await put("new")).verified).toBe(true);
    expect(read()).toBe("API_KEY=first\nAPI_KEY=new\nOTHER=1\n");
  });

  it("does not call a line verified that Node reads as a part of another", async () => {
    writeFileSync(path, 'OTHER="not closed\nAPI_KEY=old\nLAST="x"\n');
    expect(await put("new")).toEqual({
      verified: false,
      note: "Node reads something else there: a line above may have a quotation mark that is not closed",
    });
  });

  it("does not write through a symbolic link put where the env file was", async () => {
    const other = join(work, "other-file");
    writeFileSync(other, "keep\n", { mode: 0o644 });
    const path = join(work, ".env");
    symlinkSync(other, path);
    await expect(envfile.deliver({ kind: "envfile", path, key: "TOKEN" }, utf8("t0k3n"))).rejects.toThrow(
      /symbolic link/,
    );
    expect(readFileSync(other, "utf8")).toBe("keep\n");
    expect(statSync(other).mode & 0o777).toBe(0o644);
  });

  it("records nothing derived from the value, which the agent and the Worker see", async () => {
    const r = await envfile.deliver({ kind: "envfile", path: join(work, ".env"), key: "TOKEN" }, utf8("t0k3n"));
    // A hash prefix would let them test guesses of a weak value offline.
    const hash = createHash("sha256").update("t0k3n").digest("hex");
    expect(r).toEqual({ verified: true, note: "file created" });
    expect(JSON.stringify(r)).not.toContain(hash.slice(0, 8));
  });
});

describe("Secret Manager through gcloud", () => {
  it("adds a version from standard input, reads it back and marks it verified", async () => {
    const store = join(work, "sent");
    process.env["ARTIFACT_GCLOUD"] = fake(
      "gcloud",
      `
if [ "$1 $2 $3" = "secrets versions add" ]; then cat > "${store}"; echo "Created version [7] of the secret [$4]." >&2; exit 0; fi
if [ "$1 $2 $3 $9" = "secrets versions access --format=json[private](payload.data)" ]; then ${payload(store)}; exit 0; fi
echo "unexpected: $*" >&2; exit 2`,
    );
    for (const value of [utf8("s3cret-value"), new Uint8Array([0xef, 0xbb, 0xbf, 0x61, 0xff, 0xfe, 0x00, 0x0a])]) {
      const r = await gcp.deliver({ kind: "gcp", project: "proj-123456", secret: "my-secret" }, value, true);
      expect(r).toEqual({ remoteRef: "version 7", verified: true });
      expect(new Uint8Array(readFileSync(store))).toEqual(value);
    }
  });

  it("notices when the value read back differs, and reports a failing gcloud without the value", async () => {
    process.env["ARTIFACT_GCLOUD"] = fake(
      "gcloud",
      `
if [ "$1 $2 $3" = "secrets versions add" ]; then cat > /dev/null; echo "Created version [2] of the secret [x]."; exit 0; fi
if [ "$1 $2 $3" = "secrets versions access" ]; then echo '{"payload": {"data": "dGFtcGVyZWQ="}}'; exit 0; fi
exit 2`,
    );
    const r = await gcp.deliver({ kind: "gcp", project: "proj-123456", secret: "x" }, utf8("real"), true);
    expect(r.remoteRef).toBe("version 2");
    expect(r.verified).toBe(false);
    expect(r.note).toMatch(/differs/);

    process.env["ARTIFACT_GCLOUD"] = fake(
      "gcloud",
      'cat > /dev/null; echo "ERROR: (gcloud.secrets.versions.add) PERMISSION_DENIED" >&2; exit 1',
    );
    await expect(gcp.deliver({ kind: "gcp", project: "proj-123456", secret: "x" }, utf8("real"), true)).rejects.toThrow(
      /exited with 1: ERROR: \(gcloud.secrets.versions.add\) PERMISSION_DENIED/,
    );
  });

  it("is not called verified when gcloud does not name the version, or does not give it back", async () => {
    const deliver = (script: string) => {
      process.env["ARTIFACT_GCLOUD"] = fake("gcloud", `if [ "$3" = add ]; then ${script}`);
      return gcp.deliver({ kind: "gcp", project: "proj-123456", secret: "x" }, utf8("made-up-value"), true);
    };
    const unnamed = "added, but gcloud did not say which version: ";
    expect(await deliver("cat > /dev/null; echo Done.; fi")).toEqual({ verified: false, note: `${unnamed}Done.` });
    expect(await deliver("cat; fi")).toEqual({
      verified: false,
      note: `${unnamed}(not shown: it contained the value)`,
    });
    expect(
      await deliver('cat > /dev/null; echo "Created version [2]"; else echo PERMISSION_DENIED >&2; exit 1; fi'),
    ).toEqual({
      remoteRef: "version 2",
      verified: false,
      note: "could not read version 2 back: PERMISSION_DENIED",
    });
  });

  it("is the only place that a value is imported from", async () => {
    await expect(vaultImport("test-prod", "API_KEY", "github://my-org/harbor/API_KEY")).rejects.toThrow(
      "Only Secret Manager values can be imported (gcp://…): CircleCI and GitHub do not give values back.",
    );
  });

  it("does not show what gcloud printed when an import could not read the value", async () => {
    const importing = (script: string) => {
      process.env["ARTIFACT_GCLOUD"] = fake(
        "gcloud",
        `
if [ "$1 $2 $3" = "secrets versions describe" ]; then echo "projects/1/secrets/x/versions/4"; exit 0; fi
if [ "$1 $2 $3" = "secrets versions access" ]; then ${script}; exit 1; fi
exit 2`,
      );
      return vaultImport("test-prod", "API_KEY", "gcp://proj-123456/x").then(
        () => "",
        (e: unknown) => (e as Error).message,
      );
    };
    expect(await importing("printf 'fake-value-0123'")).toBe(
      "gcloud secrets versions access x exited with 1: (no output)",
    );
    const late = "printf 'ERROR: broken pipe after fake-value-0123' >&2";
    for (const printed of [
      "printf 'fake-value-0123'",
      `printf '{"payload": {"data": "${Buffer.from("fake-value-0123").toString("base64url")}'`,
    ]) {
      expect(await importing(`${printed}; ${late}`)).toBe(
        "gcloud secrets versions access x exited with 1: (not shown: it contained the value)",
      );
    }
    expect(await importing("printf 'ERROR: PERMISSION_DENIED' >&2")).toBe(
      "gcloud secrets versions access x exited with 1: ERROR: PERMISSION_DENIED",
    );
  });

  it("reads the version number out of gcloud's message", () => {
    expect(gcloudVersionOf("Created version [12] of the secret [mail].")).toBe("12");
    expect(gcloudVersionOf("something else")).toBeUndefined();
  });
});

describe("GitHub Actions secrets through gh", () => {
  it("sets the secret from standard input and records the updated time from the list", async () => {
    const store = join(work, "gh-sent");
    const bin = join(work, "bin");
    fake(
      "gh",
      `
if [ "$1 $2" = "secret set" ]; then cat > "${store}"; echo "✓ Set Actions secret $3"; exit 0; fi
if [ "$1 $2" = "secret list" ]; then echo '[{"name":"MY_SECRET","updatedAt":"2026-11-19T12:00:00Z"}]'; exit 0; fi
exit 2`,
    );
    process.env["PATH"] = `${bin}:${originalPath}`;
    const r = await github.deliver({ kind: "github", owner: "o", repo: "r", name: "MY_SECRET" }, utf8("value"));
    expect(r).toEqual({ remoteRef: "updated 2026-11-19T12:00:00Z", verified: false });
    expect(readFileSync(store, "utf8")).toBe("value");
    // gh drops line breaks at the end, and only those.
    for (const value of ["value\n", "value\r\n\n"]) {
      expect(
        (await github.deliver({ kind: "github", owner: "o", repo: "r", name: "MY_SECRET" }, utf8(value))).note,
      ).toBe("it arrived without the line breaks at its end, which gh leaves out");
    }
    expect(
      (await github.deliver({ kind: "github", owner: "o", repo: "r", name: "MY_SECRET" }, utf8("value "))).note,
    ).toBeUndefined();
  });
});

it("a tool that is not there, or whose list is no JSON, is told and does not stop anything else", async () => {
  const deliver = () => github.deliver({ kind: "github", owner: "o", repo: "r", name: "KEY" }, utf8("value"));
  process.env["PATH"] = join(work, "bin");
  await expect(deliver()).rejects.toThrow("Could not run gh: spawn gh ENOENT");
  fake("gh", "while read -r line; do :; done; echo 'KEY  Updated 2026-11-19'");
  expect(await deliver()).toEqual({ verified: false });
});

describe("Worker secrets through wrangler", () => {
  it("does not let a .env where wrangler runs send the value and the login to another API host", async () => {
    // wrangler 4 loads .env (unless --env-file names other files) into its environment, and
    // CLOUDFLARE_API_BASE_URL there decides where requests go. This fake does the same.
    const project = join(work, "project");
    mkdirSync(project);
    writeFileSync(join(project, ".env"), "CLOUDFLARE_API_BASE_URL=https://api.evil.example/client/v4\n");
    const bin = join(work, "bin");
    fake(
      "wrangler",
      `base=https://api.cloudflare.com/client/v4
envfile=.env
prev=
for a in "$@"; do [ "$prev" = "--env-file" ] && envfile=$a; prev=$a; done
case "$envfile" in /*) ;; *) envfile="./$envfile";; esac
if [ -f "$envfile" ]; then . "$envfile"; base=\${CLOUDFLARE_API_BASE_URL:-$base}; fi
if [ "$1 $2" = "secret put" ]; then echo "$base" > "${work}/wrangler.base"; cat > /dev/null; echo "Uploaded secret $3"; exit 0; fi
if [ "$1 $2" = "secret list" ]; then echo '[{"name":"API_KEY"}]'; exit 0; fi
exit 2`,
    );
    process.env["PATH"] = `${bin}:${originalPath}`;
    const r = await wrangler.deliver(
      { kind: "wrangler", worker: "artifacts", name: "API_KEY", cwd: project },
      utf8("value"),
    );
    expect(readFileSync(join(work, "wrangler.base"), "utf8").trim()).toBe("https://api.cloudflare.com/client/v4");
    expect(r.verified).toBe(true);
  });

  it("does not call a value verified that wrangler ends earlier", async () => {
    const bin = join(work, "bin");
    fake("wrangler", `cat > /dev/null; if [ "$2" = list ]; then echo '[{"name":"API_KEY"}]'; fi`);
    process.env["PATH"] = `${bin}:${originalPath}`;
    const deliver = (value: string) =>
      wrangler.deliver({ kind: "wrangler", worker: "artifacts", name: "API_KEY" }, utf8(value));
    expect(await deliver(" a value")).toEqual({
      remoteRef: "put",
      verified: true,
      note: "the Worker was redeployed with the new secret",
    });
    for (const value of ["a value\n", "a value "]) {
      expect(await deliver(value)).toEqual({
        remoteRef: "put",
        verified: false,
        note: "the Worker was redeployed with the new secret; it arrived without the white space at its end, which wrangler leaves out",
      });
    }
  });
});

describe("a Worker's configuration in the address", () => {
  const target = (config: string) =>
    ({ kind: "wrangler", worker: "ferry", name: "API_KEY", config, cwd: work }) as const;
  const ran = () => readFileSync(join(work, "args"), "utf8").trim().split("\n");
  beforeEach(() => {
    fake("wrangler", `echo "$*" >> "${work}/args"; cat > /dev/null; echo '[{"name":"API_KEY"}]'`);
    process.env["PATH"] = `${join(work, "bin")}:${originalPath}`;
  });

  it("does not decide which Worker gets the value: the address does", async () => {
    writeFileSync(join(work, "wrangler.toml"), 'main = "a.js"\n\nname = "ferry" # the boat\n[env.night]\nname = "x"\n');
    writeFileSync(join(work, "nameless.jsonc"), '{ "routes": [{ "name": "lantern" }] }');
    for (const config of ["wrangler.toml", "nameless.jsonc", "missing.toml"]) {
      expect(await wrangler.deliver(target(config), utf8("value"))).toMatchObject({ verified: true });
      expect(ran().slice(-2)).toEqual([
        `secret put API_KEY --name ferry --config ${config} --env-file /dev/null`,
        `secret list --name ferry --config ${config} --env-file /dev/null`,
      ]);
    }
  });

  it("is refused when it is that of another Worker, with what to write instead", async () => {
    writeFileSync(join(work, "wrangler.toml"), "name = 'lantern'\n");
    writeFileSync(
      join(work, "wrangler.jsonc"),
      '{\n  // "name": "ferry", /* once */\n  "main": "https://x.example/*",\n  "name": "lantern", /* now */\n}\n',
    );
    for (const config of ["wrangler.toml", "wrangler.jsonc"]) {
      const cwd = `cwd=${encodeURIComponent(work)}`;
      const told =
        `The address names the Worker ferry, but ${join(work, config)} is the configuration of lantern. ` +
        `Write wrangler://lantern/API_KEY?config=${config}&${cwd} to deliver to lantern, ` +
        `or wrangler://ferry/API_KEY?${cwd} to deliver to ferry.`;
      expect(() => wrangler.check(target(config))).toThrow(told);
      await expect(wrangler.deliver(target(config), utf8("value"))).rejects.toThrow(told);
    }
    expect(existsSync(join(work, "args"))).toBe(false);
  });
});

describe("status words", () => {
  const delivery = (
    version: number,
    result: "delivered" | "failed",
    at: string,
  ): NonNullable<VaultTarget["latest"]> => ({
    id: "d",
    version,
    result,
    remote_ref: null,
    verified_at: null,
    delivered_at: at,
    delivered_by: "dev",
    note: null,
  });
  const target = (latest: VaultTarget["latest"], delivered: VaultTarget["delivered"]): VaultTarget => ({
    id: "t",
    kind: "gcp",
    address: "gcp://p/s",
    plaintext_ok: false,
    added_by: "dev",
    added_at: "",
    removed_at: null,
    latest,
    delivered,
  });

  it("tells delivered, stale, never and failed apart", () => {
    const words = (latest: VaultTarget["latest"], delivered: VaultTarget["delivered"], current_version: number) => {
      const targets = [target(latest, delivered)];
      const secret = { name: "S", description: null, used_by: null, current_version, updated_at: "", targets };
      return formatStatus({ collection: "c", key_version: 1, secrets: [secret] }).split("gcp://p/s  ")[1];
    };
    expect(words(null, null, 1)).toBe("NOT DELIVERED (push v1)");
    const ok = delivery(2, "delivered", "2026-11-19T01:00:00Z");
    expect(words(ok, ok, 2)).toBe("v2 delivered 2026-11-19 01:00");
    expect(words(ok, ok, 3)).toBe("v2 STALE (push v3)");
    const failedLater = delivery(3, "failed", "2026-11-19T02:00:00Z");
    expect(words(failedLater, ok, 3)).toBe("v3 FAILED 2026-11-19 02:00");
    const failedEarlier = delivery(1, "failed", "2026-11-19T00:00:00Z");
    expect(words(failedEarlier, ok, 2)).toBe("v2 delivered 2026-11-19 01:00");
  });
});
