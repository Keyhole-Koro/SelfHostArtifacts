// @ts-expect-error: build.mjs makes it, which wrangler starts before it bundles this.
import built from "../../dist/index.js";
import type { Env } from "../../src/core/env.ts";

const site: Required<Pick<ExportedHandler<Env>, "fetch" | "scheduled">> = built;

/**
 * The site for the tests on the real runtime. When an answer comes before all of its request was read, workerd here loses
 * the connection for one of the next ("Network connection lost", a few times in a hundred). Cloudflare reads the rest
 * itself, and so does `wrangler dev`; here this does.
 */
export default {
  ...site,
  async fetch(request, env, ctx) {
    try {
      return await site.fetch(request, env, ctx);
    } finally {
      if (request.body && !request.bodyUsed) await request.body.pipeTo(new WritableStream());
    }
  },
} satisfies ExportedHandler<Env>;
