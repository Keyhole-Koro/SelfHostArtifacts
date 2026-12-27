import type { Context, ErrorHandler } from "hono";
import type { AppEnv, Viewer } from "../core/app.ts";
import { Refusal } from "../core/refusal.ts";
import { aloneScreen } from "./alone.ts";
import { type Html, html } from "./html.ts";
import { inLanguages, type Lang } from "./lang.ts";
import { title } from "./parts.ts";
import { type Visit, visitOf } from "./screen.ts";
import { FRAME_WORDS } from "./words.ts";

/** How refusals read for a person, by their code. `About` is what they tell beside their words. */
export type Refused<About = object> = Record<string, string | ((about: About) => string)>;

/** What can happen everywhere. In English only where a refusal says it for programs. */
const ANYWHERE = inLanguages<Refused>({
  en: {
    cross_origin: "This came from another site, so nothing was done.",
    stale_page: "This page is out of date. Load it again.",
    internal: "The site failed at this. Try again in a moment.",
  },
  ja: {
    not_found: "もうないか、あなたには公開されていません。",
    only_owner: "サイトのオーナーだけが開けます。",
    cross_origin: "ほかのサイトから送られたため、何もしていません。",
    stale_page: "ページが古くなっています。読み込み直してください。",
    overtaken: "ほかの変更と重なりました。もう一度お試しください。",
    on_its_way: "前に送ったものが、まだ届く途中です。届いたかどうかを確かめてから、送り直してください。",
    internal: "サイトの中で問題が起きました。少し待って、もう一度お試しください。",
  },
});

/** Where programs ask: agents, and GitHub. */
const PROGRAMS = /^\/(?:api|hooks)\//;

/**
 * Answers a request that is refused, in the form that whoever asked can use. A program gets the words as they are: they
 * name fields and commands. A person gets words of their own language, from `own` or from those above, on a screen when
 * the browser has asked for one, and else as text for the script that asks, with the code beside it. Both lead to what it is
 * `about`, if that has an address.
 */
export function refuse(
  c: Context<AppEnv>,
  refusal: Refusal,
  own?: Record<Lang, Refused<never>>,
  about?: string,
): Response {
  const { status, code, message, extra } = refusal;
  if (PROGRAMS.test(c.req.path)) return c.json({ error: { code, message }, ...extra }, status);
  const visit = visitOf(c);
  const words: Refused<never> = { ...ANYWHERE[visit.lang], ...own?.[visit.lang] };
  const known = Object.hasOwn(words, code) ? words[code]! : message;
  const says = typeof known === "string" ? known : known(extra as never);
  const headers = { "x-refused": code, ...(about && { "x-about": about }) };
  if (c.get("forScript")) return c.json({ error: says, ...extra }, status, headers);
  if (!asksForScreen(c)) return c.text(says, status, headers);
  const ways = c.req.method === "GET" ? waysOn(c, visit, status) : wayBack(c, visit, about);
  return c.html(
    aloneScreen(visit, { heading: headingOf(c, visit, status), inner: html`<p>${title(says)}</p>${ways}` }),
    status,
  );
}

/** For the forms of a part of the site, whose refusals have words there. `leadsTo` gives the address of what one is about. */
export const inTheirWords =
  <About extends object>(
    words: Record<Lang, Refused<About>>,
    leadsTo?: (about: Partial<About>) => string | undefined,
  ): ErrorHandler<AppEnv> =>
  (error, c) => {
    if (error instanceof Refusal) return refuse(c, error, words, leadsTo?.(error.extra));
    throw error;
  };

const SCREEN = inLanguages({
  en: {
    nothing: "Nothing here",
    closed: "Not open to you",
    notDone: "That did not work",
    broken: "Something went wrong",
    again: "Try again",
    back: "Back to the page before",
    show: "Show it",
  },
  ja: {
    nothing: "見つかりません",
    closed: "開けません",
    notDone: "できませんでした",
    broken: "うまくいきませんでした",
    again: "もう一度開く",
    back: "前の画面に戻る",
    show: "開く",
  },
});

/** One of our own pages, asked for by somebody who follows a link or sends a form, and not by a script or a program. */
const asksForScreen = ({ req, var: { nonce } }: Context<AppEnv>): boolean =>
  !!nonce &&
  (req.header("sec-fetch-dest") ?? "document") === "document" &&
  !!req.header("accept")?.includes("text/html");

function headingOf({ req }: Context<AppEnv>, { lang }: Visit, status: number): string {
  const t = SCREEN[lang];
  if (status >= 500) return t.broken;
  if (req.method !== "GET") return t.notDone;
  return status === 403 ? t.closed : status === 404 ? t.nothing : t.notDone;
}

/** To the page that the form was on, and to what the refusal is about. */
function wayBack({ req, var: { config } }: Context<AppEnv>, { lang }: Visit, about?: string): Html {
  const from = req.header("referer") ?? "";
  const href = from.startsWith(`${config.origin}/`) ? from.slice(config.origin.length) : "/";
  const t = SCREEN[lang];
  return html`<p class="acts"><a class="btn go" href="${href}">${t.back}</a>${about && html`<a class="btn" href="${about}">${t.show}</a>`}</p>`;
}

/** Whoever is not signed in has nowhere to go here. */
function waysOn(c: Context<AppEnv>, { lang, url }: Visit, status: number): Html | false {
  const viewer: Viewer | undefined = c.get("viewer");
  const t = FRAME_WORDS[lang];
  if (status >= 500)
    return html`<p class="acts"><a class="btn go" href="${url.pathname + url.search}">${SCREEN[lang].again}</a></p>`;
  return (
    !!viewer &&
    html`<p class="acts"><a class="btn go" href="/">${t.home}</a><a class="btn" href="/search">${t.search}</a></p>`
  );
}
