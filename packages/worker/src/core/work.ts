import type { Context } from "hono";
import type { AppEnv, Role } from "./app.ts";
import { attempt } from "./attempt.ts";
import type { Config, Env } from "./env.ts";

/** Who does the work. The audit log and the feed name them, and what they may see depends on them. */
export type Actor =
  | { type: "user"; id: string; name: string; role: Role }
  | { type: "device"; id: string; name: string }
  | { type: "anonymous" }
  | { type: "system" };

/** What is kept for one person alone is found by this. Whoever is none has nothing of the kind. */
export const personOf = (actor: Actor): string | null => (actor.type === "user" ? actor.id : null);

/**
 * All that a piece of work needs. What decides (secrets/secrets.ts and its like) takes this and not Hono's context: it
 * does not know whether a person, an agent or the daily cleanup asked, nor in which form the answer goes back.
 */
export interface Work {
  db: D1Database;
  blobs: R2Bucket;
  env: Env;
  config: Config;
  actor: Actor;
  /** Where the request came from. Cloudflare gives each an id. */
  request: { id: string | null; ip: string | null; userAgent: string | null };
  /** Goes on after the answer is sent. A failure goes to the Worker's log, under `what`. */
  later(what: string, task: () => Promise<unknown>): void;
}

/** What a question takes: its answer shows only what `actor` may see. */
export type Reader = Pick<Work, "db" | "actor">;

export function workOf(c: Context<AppEnv>, config: Config): Work {
  return {
    db: c.env.DB,
    blobs: c.env.BLOBS,
    env: c.env,
    config,
    actor: { type: "anonymous" },
    request: {
      id: c.req.header("cf-ray") ?? null,
      ip: c.req.header("cf-connecting-ip") ?? null,
      userAgent: c.req.header("user-agent") ?? null,
    },
    later: (what, task) => c.executionCtx.waitUntil(attempt(what, task)),
  };
}

/** From here on the request is theirs. */
export function actAs(c: Context<AppEnv>, actor: Actor): void {
  c.set("work", { ...c.get("work"), actor });
}
