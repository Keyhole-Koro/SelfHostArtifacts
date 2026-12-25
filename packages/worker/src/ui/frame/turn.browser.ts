import { all, csrf, find, make } from "../dom.browser.ts";
import type { Lang } from "../lang.ts";
import { type Answer, isSignedOut, pageOf, post, reach, sayWhy } from "../reach.browser.ts";
import { keepAsked } from "./asked.browser.ts";
import { keepScreen, type Look, screenBefore } from "./before.browser.ts";
import { keepFocus } from "./focus.browser.ts";
import { morph } from "./morph.browser.ts";
import { calm, dropSheet, isSheetUp, keepSheet, phone } from "./sheets.browser.ts";
import { keepSpots } from "./spots.browser.ts";
import { say } from "./toast.browser.ts";
import { SCRIPT_WORDS } from "./words.ts";
import { arrived } from "./writing.browser.ts";

/**
 * Going from screen to screen without loading the page anew: the server draws the whole screen as always, and only what
 * differs in it changes here. Without this script the same links and forms load the same screens.
 */

const root = document.documentElement;
const t = SCRIPT_WORDS[root.lang as Lang];
const app = (from: ParentNode = document) => from.querySelector<HTMLElement>(".app");

/** The addresses of screens with this frame. A page has none so far, and a file of an issue is no screen. */
const FRAMED =
  /^\/(?:$|(?:pages|activity|notifications|search|new|account)$|(?:p|projects)\/|settings(?:\/|$)|issues(?:\/(?!files\/)|$))/;
/** Whether one can go from here to there without a page that loads. */
export const isNear = ({ origin, pathname }: URL): boolean =>
  !!app() && origin === location.origin && FRAMED.test(pathname);

/** What was just done stands in an address for the server alone: a reload would say it again. */
function withoutDid(address: URL | string): URL {
  const url = new URL(address);
  if (url.searchParams.has("did")) url.searchParams.delete("did");
  return url;
}
history.replaceState(null, "", withoutDid(location.href));

/** The address without what only opens a sheet. */
const addressNow = () => location.pathname + location.search;
/** The one whose screen is shown, */
let shown = addressNow();
export const isShown = (): boolean => shown === addressNow();
/** and the one whose screen still stands in the window, until the panes begin to glide. */
let standing = shown;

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
  const [at, folded] = [addressNow(), document.cookie];
  const before = how === "back" ? screenBefore(at) : undefined;
  if (before) await put(before, how, signal);
  if (signal.aborted) return;
  const isAsked = how !== "refresh" && !before;
  root.classList.toggle("turning", isAsked);
  try {
    const answer = await reach(address, { signal });
    // Whoever has gone forward again before the way back was there stays where they are.
    if (signal.aborted || (how === "back" && at !== addressNow())) return;
    // They have folded a pane meanwhile, and this one was drawn without knowing that.
    if (document.cookie !== folded) return turn(address, how, held);
    if (!answer) return isAsked ? say(t.unreachable) : undefined;
    const isThere = answer.ok && isNear(answer.url);
    // The answer does not tell to which part of the screen the link leads.
    if (how === "push") answer.url.hash = new URL(address, location.href).hash;
    if (isThere || how !== "refresh") await show(answer, isThere && before ? "refresh" : how, signal, held);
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
    const answer = await post(form.action, (token) => {
      body.set("csrf", token);
      return { body };
    });
    form.ariaBusy = null;
    if (!answer || isSignedOut(answer)) {
      form.dispatchEvent(new Event("unsent", { bubbles: true })); // What shows already as if it were done goes back.
      return sayWhy(answer);
    }
    if (answer.ok) arrived(form, body);
    if (answer.ok && !signal.aborted) return await show(answer, "replace", signal, form);
    // It is refused because something is not any more as this screen shows it. Or they have gone on to another screen
    // meanwhile, and stay there: what has changed shows on that one too, as soon as it is there.
    const look = () => turn(location.href, "refresh");
    if (!signal.aborted || !isGoingOn()) await look();
    else document.addEventListener("turned", look, { once: true });
    if (answer.ok) return;
    sayWhy(answer);
    form.dispatchEvent(new CustomEvent("refused", { bubbles: true, detail: answer.refused }));
  } finally {
    isDone(signal);
  }
}

async function show(answer: Answer, how: How, signal: AbortSignal, held?: Element | null): Promise<void> {
  const next = pageOf(answer.text);
  const url = withoutDid(answer.url);
  const to = app(next);
  const [files, wanted] = [filesOf(document), filesOf(next)];
  const isNewer = [...wanted].some(([name, address]) => (files.get(name) ?? address) !== address);
  // Somewhere else, as when one has to sign in again, or a newer version of the site.
  if (!isNear(url) || !to || isNewer) return how === "refresh" ? location.reload() : location.assign(answer.url);
  for (const [name, src] of wanted) if (!files.has(name)) document.head.append(make("script", { src }));
  find<HTMLMetaElement>('meta[name="csrf"]').content = csrf(next);
  record(url, how);
  await put({ title: next.title, app: to }, how, signal, held);
}

/** Changes the screen that stands in the window into the one for the address. */
async function put({ title, app: to }: Look, how: How, signal: AbortSignal, held?: Element | null): Promise<void> {
  const from = app()!;
  shown = addressNow();
  // The sheet in which something was chosen closes. A form leaves it open.
  if (!location.hash) dropSheet();
  const change = () => {
    if (signal.aborted) return;
    if (standing !== shown) keepScreen(standing, from);
    standing = shown;
    document.title = title;
    const after = [keepAsked(held), keepFocus(), keepSheet(how), keepSpots(how, held)];
    morph(from, to);
    for (const settle of after) settle();
    // On the way back a search is again as it was, also for whoever has not left its field.
    if (how === "back")
      for (const field of all<HTMLInputElement>("[data-live]", from)) field.value = field.defaultValue;
    document.dispatchEvent(new Event("turned"));
    // Only when it is gone to does the browser scroll to a part of the screen, and mark it (:target).
    if (how === "push" && location.hash) location.replace(location.hash);
  };
  const isAlreadyThere = how === "back" && isDrawn;
  if (!glides(from, to) || isAlreadyThere || !document.startViewTransition || calm.matches || phone.matches)
    return change();
  // Panes glide to their new size instead of jumping.
  root.classList.add("glide");
  const transition = document.startViewTransition(change);
  transition.ready.catch(() => {}); // The browser had something better to do.
  await transition.updateCallbackDone;
  void transition.finished.finally(() => root.classList.remove("glide"));
}

/** Safari draws the way back itself, under a finger that comes from the edge. Then nothing glides there once more. */
let isDrawn = false;
addEventListener("popstate", ({ hasUAVisualTransition }) => {
  isDrawn = hasUAVisualTransition;
});

/** Writes the address of the screen that comes into the history of the browser. */
function record(url: URL, how: How): void {
  if (how === "push" && !isSheetUp() && url.href !== location.href) history.pushState(null, "", url);
  else if (how === "push" || how === "replace") {
    if (how === "replace" && url.pathname === location.pathname) url.hash = location.hash;
    history.replaceState(null, "", url); // The way back does not lead to a sheet.
  }
}

/** The panes of a project change their size when others come or go beside them. */
function glides(from: Element, to: Element): boolean {
  const [project, next] = [from, to].map((root) => root.querySelector(".head > .line > .name")?.getAttribute("href"));
  return !!project && project === next && panesOf(from) !== panesOf(to);
}
const panesOf = (root: Element) => root.querySelector(".proj")?.className;

/** The style and the scripts of a page, each with its address, which is another one as soon as the file is. */
const filesOf = (page: Document) =>
  new Map(
    all<HTMLScriptElement | HTMLLinkElement>("script[src], link[rel=stylesheet]", page).map((file) => {
      const address = file instanceof HTMLLinkElement ? file.href : file.src;
      return [new URL(address).pathname, address];
    }),
  );
