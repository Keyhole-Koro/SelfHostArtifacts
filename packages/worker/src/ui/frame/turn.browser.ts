import { all, csrf, make } from "../dom.browser.ts";
import type { Lang } from "../lang.ts";
import { refusalWords } from "../refusal-words.ts";
import { keepAsked } from "./asked.browser.ts";
import { keepFocus } from "./focus.browser.ts";
import { morph } from "./morph.browser.ts";
import { calm, dropSheet, keepSheet, phone } from "./sheets.browser.ts";
import { keepSpots } from "./spots.browser.ts";
import { say } from "./toast.browser.ts";
import { SCRIPT_WORDS } from "./words.ts";
import { arrived } from "./writing.browser.ts";

/**
 * Going to another address of the same project without loading the page anew, or to home after an answer there: the server
 * draws the whole screen as always, and only what differs in it changes here. Without this script the same links and forms
 * load the same screens.
 */

const root = document.documentElement;
const lang = root.lang as Lang;
const t = SCRIPT_WORDS[lang];
const app = (from: ParentNode = document) => from.querySelector<HTMLElement>(".app");

/** The part of the site within which screens are turned this way: home, or a project ("/p/Harbor"). */
function placeOf({ origin, pathname, search }: URL): string | undefined {
  if (origin !== location.origin) return undefined;
  return pathname + search === "/" ? "/" : /^\/p\/[^/]+/.exec(pathname)?.[0];
}
export const isNear = (url: URL): boolean => !!placeOf(url) && placeOf(url) === placeOf(new URL(location.href));

/** What was just done stands in an address for the server alone: a reload would say it again. */
function withoutDid(address: URL | string): URL {
  const url = new URL(address);
  if (url.searchParams.has("did")) url.searchParams.delete("did");
  return url;
}
history.replaceState(history.state, "", withoutDid(location.href));

/** The address without what only opens a sheet. */
const addressNow = () => location.pathname + location.search;
/** The one whose screen is shown. */
let shown = addressNow();
export const isShown = (): boolean => shown === addressNow();

/** What was asked for last. Only that is shown, whatever else comes back. */
let latest: { address: string; stop: AbortController } | undefined;
function ask(address: string): AbortSignal {
  latest?.stop.abort();
  latest = { address, stop: new AbortController() };
  return latest.stop.signal;
}
/** Another screen is on its way. */
export const isGoingOn = (): boolean => root.classList.contains("turning");
/** Where the reader will be, as soon as it is there. */
export const goingTo = (): string => (isGoingOn() ? latest!.address : location.href);
const isDone = (signal: AbortSignal) => {
  if (latest?.stop.signal === signal) root.classList.remove("turning");
};

/**
 * How a screen comes in the place of the one before: with a step in the history of the browser that leads back to that
 * one, without a step, as the way back itself (or forward again), or because something in it is new. For the last nobody
 * has asked: when it does not work, everything stays as it is.
 */
export type How = "push" | "replace" | "back" | "refresh";

/** `held` is an element whose place on the screen stays the same, as it is under the finger. */
export async function turn(address: string, how: How = "push", held?: Element | null): Promise<void> {
  const signal = ask(address);
  const isAsked = how !== "refresh";
  root.classList.toggle("turning", isAsked);
  try {
    const answer = await reach(address, { signal });
    if (signal.aborted) return;
    if (answer && (isAsked || (answer.ok && isNear(answer.url)))) await show(answer, how, signal, held);
    else if (isAsked) say(t.unreachable);
  } finally {
    isDone(signal);
  }
}

/**
 * Sends a form as if the page did, and shows where it leads. What the server refuses, it says in a line. Another press
 * on the form does nothing until its answer is there.
 */
export async function send(form: HTMLFormElement, button: HTMLElement | null): Promise<void> {
  if (form.ariaBusy === "true") return;
  const body = new URLSearchParams(new FormData(form, button) as unknown as Record<string, string>);
  const signal = ask(location.href);
  root.classList.add("turning");
  form.ariaBusy = "true";
  try {
    const answer = await post(form.action, body);
    form.ariaBusy = null;
    if (!answer || answer.url.pathname.startsWith("/auth/")) {
      form.dispatchEvent(new Event("unsent", { bubbles: true })); // What shows already as if it were done goes back.
      return answer ? say(t.signedOut, signIn()) : say(t.notSent);
    }
    if (answer.ok) arrived(form, body);
    if (answer.ok && !signal.aborted) return await show(answer, "replace", signal, form);
    // It is refused because something is not any more as this screen shows it. Or they have gone on to another screen
    // meanwhile, and stay there: what has changed shows on that one too, unless a third one is on its way.
    if (!signal.aborted || !isGoingOn()) await turn(location.href, "refresh");
    if (!answer.ok) say(refusalWords(answer.status, answer.text, lang));
  } finally {
    isDone(signal);
  }
}

/** Whoever has signed in again since this screen was drawn has another token now than its forms. Then it goes once more. */
async function post(address: string, body: URLSearchParams): Promise<Answer | undefined> {
  const answer = await reach(address, { method: "post", body });
  if (answer?.status !== 403) return answer;
  const token = csrf(pageOf((await reach(location.href))?.text ?? ""));
  if (!token || token === body.get("csrf")) return answer;
  body.set("csrf", token);
  return reach(address, { method: "post", body });
}

/** The way to sign in again, and back here. */
const signIn = () => make("a", { href: `/auth/login?next=${encodeURIComponent(addressNow())}` }, t.signIn);

interface Answer {
  ok: boolean;
  status: number;
  /** Where it has led to. */
  url: URL;
  text: string;
}

/** Undefined when the site cannot be reached, or need not be any more. */
async function reach(address: string, what: RequestInit = {}): Promise<Answer | undefined> {
  try {
    const answer = await fetch(address, { headers: { accept: "text/html" }, ...what });
    return { ok: answer.ok, status: answer.status, url: new URL(answer.url), text: await answer.text() };
  } catch {
    return undefined;
  }
}

const pageOf = (text: string): Document => new DOMParser().parseFromString(text, "text/html");

async function show(answer: Answer, how: How, signal: AbortSignal, held?: Element | null): Promise<void> {
  const next = pageOf(answer.text);
  const url = withoutDid(answer.url);
  const [from, to] = [app(), app(next)];
  // Somewhere else, as when one has to sign in again, or a newer version of the site.
  if (!isNear(url) || !from || !to || version(next) !== version(document))
    return how === "refresh" ? location.reload() : location.assign(answer.url);
  document.title = next.title;
  record(url, how);

  const change = () => {
    if (signal.aborted) return;
    const after = [keepAsked(held), keepFocus(), keepSheet(how), keepSpots(how, held)];
    morph(from, to);
    for (const settle of after) settle();
    // On the way back a search is again as it was, also for whoever has not left its field.
    if (how === "back")
      for (const field of all<HTMLInputElement>("[data-live]", from)) field.value = field.defaultValue;
    document.dispatchEvent(new Event("turned"));
  };
  if (sameSize(from, to) || !document.startViewTransition || calm.matches || phone.matches) return change();
  // Panes glide to their new size instead of jumping.
  root.classList.add("glide");
  const transition = document.startViewTransition(change);
  transition.ready.catch(() => {}); // The browser had something better to do.
  await transition.updateCallbackDone;
  void transition.finished.finally(() => root.classList.remove("glide"));
}

/** Writes the address of the screen that comes into the history of the browser. */
function record(url: URL, how: How): void {
  if (how === "push" && !location.hash && url.href !== location.href) history.pushState(null, "", url);
  else if (how === "push" || how === "replace") {
    // The sheet in which something was chosen closes, and the way back does not lead to it. A form leaves it open.
    if (how === "push") dropSheet();
    else url.hash = location.hash;
    history.replaceState(null, "", url);
  }
  shown = addressNow();
}

const panesOf = (root: Element) => root.querySelector(".proj")?.className;
const sameSize = (from: Element, to: Element) => panesOf(from) === panesOf(to);
/** Of the scripts and the style: with another one, the page has to load anew. */
const version = (page: Document) =>
  all<HTMLScriptElement | HTMLLinkElement>("script[src], link[rel=stylesheet]", page)
    .map((file) => file.getAttribute("src") ?? file.getAttribute("href"))
    .join();
