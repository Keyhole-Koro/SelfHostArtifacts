import { createServer, type RequestListener, type Server } from "node:http";
import { createServer as createSecureServer } from "node:https";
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

/** What the data centre keeps for a while. Nothing gets old in a test. */
export const kept = new Map<string, Response>();
const caches = {
  open: async (name: string) => ({
    match: async (key: string) => kept.get(`${name} ${key}`)?.clone(),
    put: async (key: string, answer: Response) => void kept.set(`${name} ${key}`, answer),
  }),
};
Object.assign(globalThis, { caches });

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

/** What closes all that serve() and serveBeside() have opened. */
let closers: (() => void)[] = [];
let port = 0;

async function listen(server: Server, at: number, host: string): Promise<AddressInfo> {
  await new Promise<void>((ready) => server.listen(at, host, ready));
  closers.push(() => {
    server.close();
    server.closeAllConnections();
  });
  return server.address() as AddressInfo;
}

/** What answers in the place of the site, if it does. */
type Instead = (asked: Request) => Response | undefined;

/** `scheme` is what the browser has asked with. */
const answersBrowser =
  (scheme: "http" | "https", instead: Instead = () => undefined): RequestListener =>
  async (asked, reply) => {
    try {
      const headers = new Headers(asked.headers as Record<string, string>);
      if (scheme === "http" && headers.has("cookie"))
        headers.set("cookie", headers.get("cookie")!.replace(/\b(?=artifact_)/g, "__Host-"));
      const body = asked.method === "GET" || asked.method === "HEAD" ? null : await buffer(asked);
      const address = `${scheme}://${asked.headers.host}${asked.url}`;
      const request = new Request(address, { method: asked.method!, headers, body });
      const response = instead(request) ?? (await answer(request));
      const sent = Object.fromEntries(response.headers);
      // Without https WebKit takes no cookie that is Secure, which one named __Host-… has to be.
      const cookies = response.headers
        .getSetCookie()
        .map((cookie) => (scheme === "https" ? cookie : cookie.replace("__Host-", "").replace("; Secure", "")));
      reply.writeHead(response.status, { ...sent, "set-cookie": cookies });
      reply.end(new Uint8Array(await response.arrayBuffer()));
    } catch (e) {
      console.error(e);
      reply.writeHead(500).end();
    }
  };

/** The site is at `host`, and was at `former` before. The functions in helpers.ts ask it there. */
export function siteAt(host: string, former = "", scheme = "http"): void {
  env.APP_HOST = host;
  env.FORMER_HOSTS = former;
  env.NEXT_HOST = "";
  ORIGIN = `${scheme}://${host}`;
}

function closeAll(): void {
  for (const close of closers) close();
  closers = [];
}

/**
 * Opens the site to real browsers, on a free port of this computer. ORIGIN and env.APP_HOST become its address, so the
 * functions in helpers.ts and a browser see the same site. Returns the function that closes it.
 */
export async function serve(): Promise<() => void> {
  ({ port } = await listen(createServer(answersBrowser("http")), 0, "localhost"));
  siteAt(`localhost:${port}`);
  return closeAll;
}

/** The same site at a second host of this computer, for one that moves from one to the other. Returns that host. */
export async function serveBeside(): Promise<string> {
  const isThere = await fetch(`http://127.0.0.1:${port}/health`, { redirect: "manual" }).then(
    () => true,
    () => false,
  );
  if (!isThere) await listen(createServer(answersBrowser("http")), port, "127.0.0.1");
  return `127.0.0.1:${port}`;
}

/** Opens it with https, for browsers that are told to find `host` there. Returns the port, and what closes it. */
export async function serveSecurely(
  host: string,
  certificate: { key: string; cert: string },
  instead?: Instead,
): Promise<{ port: number; close: () => void }> {
  const at = await listen(createSecureServer(certificate, answersBrowser("https", instead)), 0, "127.0.0.1");
  siteAt(host, "", "https");
  return { port: at.port, close: closeAll };
}
