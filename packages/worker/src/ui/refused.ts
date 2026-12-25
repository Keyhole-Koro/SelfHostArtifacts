import type { ErrorHandler } from "hono";
import type { AppEnv } from "../core/app.ts";
import { Refusal, refuse } from "../core/refusal.ts";
import { inLanguages, type Lang, langOf } from "./lang.ts";

/** How refusals read for a person, by their code. `About` is what they tell beside their words. */
export type Refused<About = object> = Record<string, string | ((about: About) => string)>;

/** What can come of any form. */
const OF_EVERY_FORM = inLanguages<Refused>({
  en: { stale_page: "This page is out of date. Load it again." },
  ja: { stale_page: "ページが古くなっています。読み込み直してください。" },
});

/**
 * Answers a form that is refused. Whoever sent it is a person, while the words of a refusal are for agents: they name
 * fields and commands. So whatever a person can meet has words of its own here, in their language.
 */
export const inTheirWords =
  <About extends object>(words: Record<Lang, Refused<About>>): ErrorHandler<AppEnv> =>
  (error, c) => {
    if (!(error instanceof Refusal)) throw error;
    const { status, code, message, extra } = error;
    const lang = langOf(c.req.header("accept-language"));
    const own = { ...OF_EVERY_FORM[lang], ...words[lang] }[code] ?? message;
    const says = typeof own === "string" ? own : own(extra as About);
    return refuse(c, new Refusal(status, code, says, extra));
  };
