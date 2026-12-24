import { join } from "node:path";
import { afterAll, beforeAll } from "@artifact/testing";
import { createTestHarness } from "wrangler";
import type { Env } from "../src/core/env.ts";
import { env, SELF } from "../test/support/runtime.ts";

/**
 * From here on, `env` and `SELF` of this file's tests are the real site: the Worker as wrangler bundles it, in workerd,
 * with its D1 and R2, empty at the start. So a file of tests that uses nothing else runs on it as it is:
 *
 *   useRealSite();
 *   await import("../test/pages.test.ts");
 *
 * `vars` take the place of those in wrangler.toml.
 */
export function useRealSite(vars: Record<string, string> = {}) {
  const secrets = { SESSION_SECRET: env.SESSION_SECRET!, CONTENT_TOKEN_SECRET: env.CONTENT_TOKEN_SECRET! };
  const server = createTestHarness({
    workers: [
      {
        configPath: join(import.meta.dirname, "../wrangler.toml"),
        prebuiltWorkerDir: process.env["TEST_SITE"]!, // scripts/test.mjs makes it
        secrets,
        vars,
      },
    ],
  });

  beforeAll(async () => {
    await server.listen();
    const worker = server.getWorker<Env>();
    await worker.applyD1Migrations("DB");
    Object.assign(env, await worker.getEnv());
    SELF.fetch = async (input, init) => {
      const request = new Request(input, init);
      const { method, headers, redirect } = request;
      const body = request.body && new Uint8Array(await request.arrayBuffer());
      // The host stays the one of the request, so this is http://localhost:8787 for the Worker, whatever its port is.
      return (await server.fetch(request.url, {
        method,
        headers: [...headers],
        redirect,
        body,
      } as object)) as unknown as Response;
    };
  });
  afterAll(() => server.close());
  return server;
}
