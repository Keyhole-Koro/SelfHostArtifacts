import { spawn } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomId } from "../../src/core/encoding.ts";
import { ORIGIN, signedFetch, type TestDevice } from "./helpers.ts";
import { env } from "./runtime.ts";

const CLI = join(import.meta.dirname, "../../../cli/src/cli.ts");

export interface Ran {
  code: number | null;
  stdout: string;
  stderr: string;
}
export interface Computer {
  name: string;
  home: string;
  profile: string;
  device: TestDevice;
  run(args: string[], input?: string, more?: Record<string, string>): Promise<Ran>;
  api(method: string, path: string, json?: unknown): Promise<{ status: number; body: any }>;
}

/** A paired computer of a person, with a profile of its own for the real command. */
export async function computer(name: string, userId: string | null = null): Promise<Computer> {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const id = randomId();
  await env.DB.prepare("insert into devices (id, name, public_key, created_at, user_id) values (?, ?, ?, ?, ?)")
    .bind(id, name, publicKey.export({ format: "jwk" }).x!, new Date().toISOString(), userId)
    .run();
  const home = mkdtempSync(join(tmpdir(), "scratch-"));
  const profile = join(home, "config", "artifact", "default");
  mkdirSync(profile, { recursive: true, mode: 0o700 });
  writeFileSync(join(profile, "key.pem"), privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  writeFileSync(
    join(profile, "config.json"),
    JSON.stringify({ host: new URL(ORIGIN).host, device_id: id, device_name: name }),
    { mode: 0o600 },
  );
  const key = await crypto.subtle.importKey(
    "pkcs8",
    privateKey.export({ type: "pkcs8", format: "der" }),
    { name: "Ed25519" },
    true,
    ["sign"],
  );
  const device = { id, privateKey: key };
  return {
    name,
    home,
    profile,
    device,
    run: (args, input, more = {}) =>
      new Promise((done, reject) => {
        const child = spawn(process.execPath, [CLI, ...args], {
          cwd: home,
          env: {
            PATH: "/usr/bin:/bin",
            TMPDIR: tmpdir(),
            HOME: home,
            XDG_CONFIG_HOME: join(home, "config"),
            ARTIFACT_KEYRING: "file",
            ARTIFACT_BROWSER: "none",
            NODE_NO_WARNINGS: "1",
            ...more,
          },
          stdio: ["pipe", "pipe", "pipe"],
        });
        let [stdout, stderr] = ["", ""];
        child.stdout.on("data", (d) => (stdout += d));
        child.stderr.on("data", (d) => (stderr += d));
        child.on("error", reject);
        child.on("close", (code) => done({ code, stdout, stderr }));
        child.stdin.on("error", () => undefined);
        child.stdin.end(input ?? "");
      }),
    api: async (method, path, json) => {
      const res = await signedFetch(device, method, path, json === undefined ? {} : { body: JSON.stringify(json) });
      const text = await res.text();
      try {
        return { status: res.status, body: JSON.parse(text) };
      } catch {
        return { status: res.status, body: text };
      }
    },
  };
}
