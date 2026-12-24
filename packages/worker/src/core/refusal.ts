import type { Context, MiddlewareHandler } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { AppEnv } from "./app.ts";

/**
 * A request that is not carried out, and why, in words that say what to do next: the command shows them to the agent as
 * they are. It is thrown where the reason is found, and `refuse` answers it. What else is thrown is a fault of ours.
 */
export class Refusal extends Error {
  readonly status: ContentfulStatusCode;
  /** For programs. The words may change, this may not. */
  readonly code: string;
  /** More fields for the answer. */
  readonly extra: object;

  constructor(status: ContentfulStatusCode, code: string, message: string, extra: object = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

/** Where programs ask: agents, and GitHub. */
const PROGRAMS = /^\/(?:api|hooks)\//;

/** Puts a refusal in the form of whoever asked: a program, a script of our pages, or a person. */
export function refuse(c: Context<AppEnv>, refusal: Refusal): Response {
  const { status, code, message, extra } = refusal;
  if (PROGRAMS.test(c.req.path)) return c.json({ error: { code, message }, ...extra }, status);
  return c.get("forScript") ? c.json({ error: message, ...extra }, status) : c.text(message, status);
}

/** For what a script of our pages asks for. */
export const forScript: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set("forScript", true);
  await next();
};
