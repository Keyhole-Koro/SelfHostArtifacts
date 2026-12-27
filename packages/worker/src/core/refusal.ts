import type { MiddlewareHandler } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { AppEnv } from "./app.ts";

/**
 * A request that is not carried out, and why, in words that say what to do next: the command shows them to the agent as
 * they are. It is thrown where the reason is found, and ui/refused.ts answers it. What else is thrown is a fault of ours.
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

/** For what a script of our pages asks for: it gets every refusal as JSON. */
export const forScript: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set("forScript", true);
  await next();
};
