import { spawn } from "node:child_process";
import { generateKeyPairSync, verify } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CONTENT_HASH_HEADER, canonicalRequest, parseSignatureHeader } from "@artifact/shared";

/**
 * The command itself, run as a person runs it, in a throwaway profile and against a server on this
 * computer. The server notes every request and checks its signature against the address that arrived,
 * as the Worker does.
 */

export interface Ran {
  code: number | null;
  stdout: string;
  stderr: string;
  /** Standard output as it came, for values that are not text. */
  bytes: Buffer;
}

export interface CliFixture {
  /** A folder of its own, which is also the home directory of the command. */
  work: string;
  /** Where the command keeps its profile. */
  profile: string;
  origin: string;
  /** "METHOD /path?query" of every request the server got. */
  requests: string[];
  /** The bodies of the requests that had one, as text. */
  bodies: string[];
  run(args: string[], options?: { input?: string | Uint8Array; env?: Record<string, string> }): Promise<Ran>;
  close(): Promise<void>;
}

/** What the server answers; nothing: 200 and an empty object. */
export type Answer = (
  method: string,
  url: string,
  body: string,
) => { status?: number; json?: unknown; text?: string } | undefined;

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));

/** Runs the command with an environment of its own: nothing of the person who runs the tests is in it. */
export function runCli(args: string[], env: Record<string, string>, input?: string | Uint8Array): Promise<Ran> {
  return new Promise((done, reject) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      cwd: env["HOME"],
      env: {
        PATH: "/usr/bin:/bin",
        TMPDIR: tmpdir(),
        ARTIFACT_KEYRING: "file",
        ARTIFACT_BROWSER: "none",
        NODE_NO_WARNINGS: "1",
        ...env,
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
    const out: Buffer[] = [];
    let stderr = "";
    child.stdout.on("data", (d: Buffer) => out.push(d));
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString()));
    child.on("error", reject);
    child.on("close", (code) => {
      const bytes = Buffer.concat(out);
      done({ code, stdout: bytes.toString("utf8"), stderr, bytes });
    });
    child.stdin.on("error", () => undefined);
    child.stdin.end(input ?? "");
  });
}

export async function cliFixture(answer: Answer = () => undefined): Promise<CliFixture> {
  const work = mkdtempSync(join(tmpdir(), "artifact-cli-fixture-"));
  const profile = join(work, "config", "artifact", "default");
  mkdirSync(profile, { recursive: true, mode: 0o700 });
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  writeFileSync(join(profile, "key.pem"), privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });

  const requests: string[] = [];
  const bodies: string[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (d: Buffer) => chunks.push(d));
    req.on("end", () => {
      const [method, url, body] = [req.method!, req.url!, Buffer.concat(chunks).toString("utf8")];
      requests.push(`${method} ${url}`);
      if (body) bodies.push(body);
      const p = parseSignatureHeader(req.headers.authorization);
      const pairing = url.startsWith("/api/v1/devices/pair"); // what a computer asks before the site knows its key
      const signed =
        pairing ||
        (p &&
          verify(
            null,
            Buffer.from(canonicalRequest(method, url, p.ts, p.nonce, String(req.headers[CONTENT_HASH_HEADER]))),
            publicKey,
            Buffer.from(p.sig, "base64url"),
          ));
      const r = signed
        ? (answer(method, url, body) ?? { json: {} })
        : {
            status: 401,
            json: { error: { code: "bad_signature", message: "The signature does not match this request." } },
          };
      res.writeHead(r.status ?? 200, {
        "content-type": r.text === undefined ? "application/json" : "text/html; charset=utf-8",
      });
      res.end(r.text ?? JSON.stringify(r.json));
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  writeFileSync(join(profile, "config.json"), JSON.stringify({ host, device_id: "dev1", device_name: "laptop" }), {
    mode: 0o600,
  });

  return {
    work,
    profile,
    origin: `http://${host}`,
    requests,
    bodies,
    run: (args, { input, env } = {}) =>
      runCli(args, { HOME: work, XDG_CONFIG_HOME: join(work, "config"), ...env }, input),
    close: () => new Promise<void>((done) => server.close(() => done())),
  };
}
