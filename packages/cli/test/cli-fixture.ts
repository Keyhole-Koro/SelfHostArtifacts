import { spawn } from "node:child_process";
import { generateKeyPairSync, type KeyObject, verify } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CONTENT_HASH_HEADER, canonicalRequest, parseSignatureHeader } from "@codesk/shared";

/**
 * A stand-in for the site on this computer, and a throwaway profile that is paired with it, in which the
 * command runs as a person runs it. The stand-in notes every request and checks its signature against the
 * address that arrived, as the site does.
 */

export interface Ran {
  code: number | null;
  stdout: string;
  stderr: string;
  /** Standard output as it came, for values that are not text. */
  bytes: Buffer;
}

/** What stands before and behind the command, as in `a | codesk … | b`. */
export interface Around {
  input?: string | Uint8Array;
  /** Whoever reads what it prints leaves after so many bytes, as `head` does. */
  leavesAfter?: number;
}

export interface CliFixture {
  /** A folder of its own, which is also the home directory of the command. */
  work: string;
  /** Where the command keeps its profile. */
  profile: string;
  origin: string;
  /** "METHOD /path?query" of every request the stand-in got. */
  requests: string[];
  /** The bodies of the requests that had one, as text. */
  bodies: string[];
  /** The key that the site knows this computer by. */
  publicKey: KeyObject;
  run(args: string[], options?: Around & { env?: Record<string, string> }): Promise<Ran>;
  close(): Promise<void>;
}

export interface Reply {
  status?: number;
  json?: unknown;
  text?: string;
  picture?: Uint8Array;
  /** Where it sends the command to instead. */
  location?: string;
  headers?: Record<string, string>;
}

/** What the stand-in answers. Nothing: 200 and an empty object. "hang up": it breaks off. "wait": it never answers. */
export type Answer = (method: string, url: string, body: string) => Reply | "hang up" | "wait" | undefined;

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));

/** Runs the command with an environment of its own: nothing of the person who runs the tests is in it. */
export function runCli(args: string[], env: Record<string, string>, around: Around = {}): Promise<Ran> {
  return new Promise((done, reject) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      cwd: env["HOME"],
      env: {
        PATH: "/usr/bin:/bin",
        TMPDIR: tmpdir(),
        CODESK_KEYRING: "file",
        CODESK_BROWSER: "none",
        NODE_NO_WARNINGS: "1",
        ...env,
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
    const out: Buffer[] = [];
    let stderr = "";
    let left = around.leavesAfter ?? Infinity;
    child.stdout.on("data", (d: Buffer) => {
      out.push(d);
      left -= d.length;
      if (left <= 0) child.stdout.destroy();
    });
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString()));
    child.on("error", reject);
    child.on("close", (code) => {
      const bytes = Buffer.concat(out);
      done({ code, stdout: bytes.toString("utf8"), stderr, bytes });
    });
    child.stdin.on("error", () => undefined);
    child.stdin.end(around.input ?? "");
  });
}

/** A home directory with the profile of a computer that is paired with the site at `host`. */
export function pairedHome(host: string): { work: string; profile: string; publicKey: KeyObject } {
  const work = mkdtempSync(join(tmpdir(), "codesk-cli-fixture-"));
  const profile = join(work, "config", "codesk", "default");
  mkdirSync(profile, { recursive: true, mode: 0o700 });
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  writeFileSync(join(profile, "key.pem"), privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  writeFileSync(join(profile, "config.json"), JSON.stringify({ host, device_id: "dev1", device_name: "laptop" }), {
    mode: 0o600,
  });
  return { work, profile, publicKey };
}

/** From here on, what a test calls in its own process uses the profile in such a home directory. */
export function useProfile({ work }: { work: string }): void {
  process.env["XDG_CONFIG_HOME"] = join(work, "config");
  process.env["CODESK_KEYRING"] = "file";
  delete process.env["CODESK_PROFILE"];
}

/** The site asks for a signature wherever its API is called, but not of a computer that is being paired. */
const needsSignature = (url: string) => url.startsWith("/api/") && !url.startsWith("/api/v1/devices/pair");

function isSigned(req: IncomingMessage, publicKey: KeyObject): boolean {
  const p = parseSignatureHeader(req.headers.authorization);
  if (!p) return false;
  const signed = canonicalRequest(req.method!, req.url!, p.ts, p.nonce, String(req.headers[CONTENT_HASH_HEADER]));
  return verify(null, Buffer.from(signed), publicKey, Buffer.from(p.sig, "base64url"));
}

const refusal = (status: number, code: string, message: string): Reply => ({
  status,
  json: { error: { code, message } },
});

/** With `same`: another host of the same site. It knows the computer of the first one, and has no profile of its own. */
export async function cliFixture(answer: Answer = () => undefined, same?: CliFixture): Promise<CliFixture> {
  const requests: string[] = [];
  const bodies: string[] = [];

  const replyTo = (req: IncomingMessage, body: string): Reply | "hang up" | "wait" => {
    if (needsSignature(req.url!) && !isSigned(req, publicKey))
      return refusal(401, "bad_signature", "The signature does not match this request.");
    try {
      return answer(req.method!, req.url!, body) ?? { json: {} };
    } catch (e) {
      return refusal(500, "test", String(e));
    }
  };

  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (d: Buffer) => chunks.push(d));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      requests.push(`${req.method} ${req.url}`);
      if (body) bodies.push(body);
      const reply = replyTo(req, body);
      if (reply === "hang up") return req.socket.destroy();
      if (reply === "wait") return undefined;
      const { status, json, text, picture, location, headers } = reply;
      const type = picture ? "image/png" : text === undefined ? "application/json" : "text/html; charset=utf-8";
      res.writeHead(status ?? (location ? 302 : 200), {
        "content-type": type,
        // Nothing stays open between two tests. fetch() sets a timer for it, and does not get rid of that one when the
        // next test has the clock in its hands: it goes off 4 seconds later, and the file fails.
        connection: "close",
        ...(location && { location }),
        ...headers,
      });
      res.end(picture ?? text ?? JSON.stringify(json));
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  const { work, profile, publicKey } = same ?? pairedHome(host);

  return {
    work,
    profile,
    origin: `http://${host}`,
    requests,
    bodies,
    publicKey,
    run: (args, { env, ...around } = {}) =>
      runCli(args, { HOME: work, XDG_CONFIG_HOME: join(work, "config"), ...env }, around),
    close: () =>
      new Promise<void>((done) => {
        server.close(() => done());
        // Also those that still wait for an answer.
        server.closeAllConnections();
      }),
  };
}
