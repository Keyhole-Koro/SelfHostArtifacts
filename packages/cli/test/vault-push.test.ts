import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { VaultTarget } from "@artifact/shared";
import { afterEach, beforeEach, describe, expect, it } from "@artifact/testing";
import { ArtifactError } from "../src/client.ts";
import { utf8 } from "../src/vault-crypto.ts";
import {
  deliverEnvfile,
  deliverGcp,
  deliverGithub,
  deliverWrangler,
  gcloudVersionOf,
  targetState,
  vaultImport,
  writeEnvLine,
} from "../src/vault-push.ts";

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
  it("creates the file with mode 0600, replaces an existing line, keeps the others, and quotes when needed", () => {
    const path = join(work, ".env.local");
    expect(writeEnvLine(path, "API_KEY", "abc123")).toEqual({ created: true });
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(readFileSync(path, "utf8")).toBe("API_KEY=abc123\n");
    writeFileSync(path, "# dev\nexport API_KEY=old\nOTHER=1\n");
    expect(writeEnvLine(path, "API_KEY", 'with space # and "quote"')).toEqual({ created: false });
    expect(readFileSync(path, "utf8")).toBe('# dev\nAPI_KEY="with space # and \\"quote\\""\nOTHER=1\n');
    writeEnvLine(path, "NEW_KEY", "x");
    expect(readFileSync(path, "utf8")).toBe('# dev\nAPI_KEY="with space # and \\"quote\\""\nOTHER=1\nNEW_KEY=x\n');
  });

  it("delivers to an env file and verifies by reading it back", () => {
    const path = join(work, ".env");
    const r = deliverEnvfile({ kind: "envfile", path, key: "TOKEN" }, utf8("t0k3n"));
    expect(r.verified).toBe(true);
    expect(readFileSync(path, "utf8")).toBe("TOKEN=t0k3n\n");
    expect(() => deliverEnvfile({ kind: "envfile", path, key: "TOKEN" }, utf8("two\nlines"))).toThrow(ArtifactError);
  });

  it("does not write through a symbolic link put where the env file was", () => {
    const other = join(work, "other-file");
    writeFileSync(other, "keep\n", { mode: 0o644 });
    const path = join(work, ".env");
    symlinkSync(other, path);
    expect(() => deliverEnvfile({ kind: "envfile", path, key: "TOKEN" }, utf8("t0k3n"))).toThrow(/symbolic link/);
    expect(readFileSync(other, "utf8")).toBe("keep\n");
    expect(statSync(other).mode & 0o777).toBe(0o644);
  });

  it("records nothing derived from the value, which the agent and the Worker see", () => {
    const r = deliverEnvfile({ kind: "envfile", path: join(work, ".env"), key: "TOKEN" }, utf8("t0k3n"));
    // A hash prefix would let them test guesses of a weak value offline.
    const hash = createHash("sha256").update("t0k3n").digest("hex");
    expect(r.remoteRef).toBeUndefined();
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
      const r = await deliverGcp({ kind: "gcp", project: "proj-123456", secret: "my-secret" }, value, true);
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
    const r = await deliverGcp({ kind: "gcp", project: "proj-123456", secret: "x" }, utf8("real"), true);
    expect(r.remoteRef).toBe("version 2");
    expect(r.verified).toBe(false);
    expect(r.note).toMatch(/differs/);

    process.env["ARTIFACT_GCLOUD"] = fake(
      "gcloud",
      'cat > /dev/null; echo "ERROR: (gcloud.secrets.versions.add) PERMISSION_DENIED" >&2; exit 1',
    );
    await expect(deliverGcp({ kind: "gcp", project: "proj-123456", secret: "x" }, utf8("real"), true)).rejects.toThrow(
      /exited with 1: ERROR: \(gcloud.secrets.versions.add\) PERMISSION_DENIED/,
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
    const r = await deliverGithub({ kind: "github", owner: "o", repo: "r", name: "MY_SECRET" }, utf8("value"));
    expect(r).toEqual({ remoteRef: "updated 2026-11-19T12:00:00Z", verified: false });
    expect(readFileSync(store, "utf8")).toBe("value");
    // gh drops line breaks at the end, and only those.
    for (const value of ["value\n", "value\r\n\n"]) {
      expect(
        (await deliverGithub({ kind: "github", owner: "o", repo: "r", name: "MY_SECRET" }, utf8(value))).note,
      ).toBe("it arrived without the line breaks at its end, which gh leaves out");
    }
    expect(
      (await deliverGithub({ kind: "github", owner: "o", repo: "r", name: "MY_SECRET" }, utf8("value "))).note,
    ).toBeUndefined();
  });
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
    const r = await deliverWrangler(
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
      deliverWrangler({ kind: "wrangler", worker: "artifacts", name: "API_KEY" }, utf8(value));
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
    expect(targetState(target(null, null), 1)).toBe("never");
    const ok = delivery(2, "delivered", "2026-11-19T01:00:00Z");
    expect(targetState(target(ok, ok), 2)).toBe("delivered");
    expect(targetState(target(ok, ok), 3)).toBe("stale");
    const failedLater = delivery(3, "failed", "2026-11-19T02:00:00Z");
    expect(targetState(target(failedLater, ok), 3)).toBe("failed");
    const failedEarlier = delivery(1, "failed", "2026-11-19T00:00:00Z");
    expect(targetState(target(failedEarlier, ok), 2)).toBe("delivered");
  });
});
