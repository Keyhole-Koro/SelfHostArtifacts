import type { ErrorHandler } from "hono";
import type { AppEnv } from "../core/app.ts";
import { Refusal, refuse } from "../core/refusal.ts";
import { type Lang, langOf } from "./lang.ts";

/** How refusals read for a person, by their code. `About` is what they tell beside their words. */
export type Refused<About = object> = Record<string, string | ((about: About) => string)>;

/**
 * Answers a form that is refused. Whoever sent it is a person, while the words of a refusal are for agents: they name
 * fields and commands. So whatever a person can meet has words of its own here, in their language.
 */
export const inTheirWords =
  <About extends object>(words: Record<Lang, Refused<About>>): ErrorHandler<AppEnv> =>
  (error, c) => {
    if (!(error instanceof Refusal)) throw error;
    const { status, code, message, extra } = error;
    const own = words[langOf(c.req.header("accept-language"))][code] ?? message;
    const says = typeof own === "string" ? own : own(extra as About);
    return refuse(c, new Refusal(status, code, says, extra));
  };
