import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import type { Env } from "../../src/core/env.ts";
import worker from "../../src/index.ts";
import { Allowance } from "./allowance.ts";
import { D1, openD1 } from "./d1.ts";
import { R2 } from "./r2.ts";

/**
 * As much of the Workers runtime as the tests need, in the test's own process: the Worker is called like a function,
 * and has D1 and R2 from d1.ts and r2.ts. A test file is a process of its own, so each begins with an empty site.
 *
 * What only the real runtime can tell is in packages/worker/runtime.
 */

/** What the Worker gets as `env`. Variables and limits are those of wrangler.toml. */
export const env: Env = {
  DB: openD1(join(import.meta.dirname, "../../migrations")) as unknown as D1Database,
  BLOBS: new R2() as unknown as R2Bucket,
  PAIR_LIMITER: rateLimiter(5),
  APP_HOST: "localhost:8787",
  KEEP_VERSIONS: "0",
  TRASH_DAYS: "30",
  DEV_LOGIN: "true",
  SESSION_SECRET: "test-session-secret",
  CONTENT_TOKEN_SECRET: "test-content-secret",
};

/** Where the site is. serve() changes it to where a browser finds it. */
export let ORIGIN = `http://${env.APP_HOST}`;

/** Lets each key through so many times. No minute ends in a test. */
function rateLimiter(limit: number): RateLimit {
  const seen = new Map<string, number>();
  return {
    async limit({ key }) {
      seen.set(key, (seen.get(key) ?? 0) + 1);
      return { success: seen.get(key)! <= limit };
    },
  };
}

export interface TestContext extends ExecutionContext {
  waiting: Promise<unknown>[];
}

export function createExecutionContext(): TestContext {
  const waiting: Promise<unknown>[] = [];
  return {
    waiting,
    waitUntil: (work: Promise<unknown>) => void waiting.push(work),
    passThroughOnException() {},
    props: {},
  } as unknown as TestContext;
}

/** Until all is done that the Worker goes on with after its answer, and what that begins in its turn. */
export async function waitOnExecutionContext(ctx: TestContext): Promise<void> {
  for (const work of ctx.waiting) await work;
}

async function answer(request: Request): Promise<Response> {
  const ctx = createExecutionContext();
  const allowance = new Allowance();
  const DB = env.DB instanceof D1 ? (env.DB.forOneRequest(allowance) as unknown as D1Database) : env.DB;
  const BLOBS = env.BLOBS instanceof R2 ? (env.BLOBS.forOneRequest(allowance) as unknown as R2Bucket) : env.BLOBS;
  const response = await worker.fetch(request, { ...env, DB, BLOBS }, ctx);
  await waitOnExecutionContext(ctx);
  if ((DB as unknown as D1).running)
    throw new Error(
      `${request.method} ${request.url}: a query was still running after the answer. Is an await missing?`,
    );
  return response;
}

/** The site. Like any fetch this follows redirects, unless the request says `redirect: "manual"`. */
export const SELF = {
  async fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    let request = new Request(input, init);
    for (;;) {
      const response = await answer(request);
      const to = response.headers.get("location");
      if (request.redirect !== "follow" || response.status < 300 || response.status > 399 || to === null)
        return response;
      request = new Request(new URL(to, request.url), { headers: request.headers });
    }
  },
};

/**
 * Opens the site to real browsers, on a free port of this computer. ORIGIN and env.APP_HOST become its address, so the
 * functions in helpers.ts and a browser see the same site. Returns the function that closes it.
 */
export async function serve(): Promise<() => void> {
  const server = createServer(async (asked, reply) => {
    try {
      const headers = new Headers(asked.headers as Record<string, string>);
      if (headers.has("cookie")) headers.set("cookie", headers.get("cookie")!.replace(/\b(?=artifact_)/g, "__Host-"));
      const body = asked.method === "GET" || asked.method === "HEAD" ? null : await buffer(asked);
      const response = await answer(
        new Request(`http://${asked.headers.host}${asked.url}`, { method: asked.method!, headers, body }),
      );
      const sent = Object.fromEntries(response.headers);
      // Without https WebKit takes no cookie that is Secure, which one named __Host-… has to be.
      const cookies = response.headers
        .getSetCookie()
        .map((cookie) => cookie.replace("__Host-", "").replace("; Secure", ""));
      reply.writeHead(response.status, { ...sent, "set-cookie": cookies });
      reply.end(new Uint8Array(await response.arrayBuffer()));
    } catch (e) {
      console.error(e);
      reply.writeHead(500).end();
    }
  });
  await new Promise<void>((ready) => server.listen(0, "localhost", ready));
  env.APP_HOST = `localhost:${(server.address() as AddressInfo).port}`;
  ORIGIN = `http://${env.APP_HOST}`;
  return () => {
    server.close();
    server.closeAllConnections();
  };
}
