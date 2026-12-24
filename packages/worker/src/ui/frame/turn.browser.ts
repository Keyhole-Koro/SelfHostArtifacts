import { all } from "../dom.browser.ts";
import { morph } from "./morph.browser.ts";
import { phrases } from "./phrases.browser.ts";

/**
 * Going to another address of the same project without loading the page anew: the server draws the whole screen as always,
 * and only what differs in it changes here. Without this script the same links and forms load the same screens.
 */

const app = (from: ParentNode = document) => from.querySelector<HTMLElement>(".app");

/** The part of the site within which screens are turned this way: "/p/Harbor". */
const placeOf = (url: URL): string | undefined =>
  url.origin === location.origin ? /^\/p\/[^/]+/.exec(url.pathname)?.[0] : undefined;
export const isNear = (url: URL): boolean => !!placeOf(url) && placeOf(url) === placeOf(new URL(location.href));

let latest: AbortController | undefined;

/** `held`: an element whose place on the screen stays the same, as it is under the finger. */
export interface Turn {
  /** What becomes of the history of the browser: a new entry, another address for this one, or nothing. */
  how?: "push" | "replace" | "stay";
  held?: Element | null;
}

export async function turn(url: string, { how = "push", held }: Turn = {}): Promise<void> {
  latest?.abort();
  latest = new AbortController();
  const { signal } = latest;
  document.documentElement.classList.add("turning");
  try {
    const answer = await fetch(url, { signal, headers: { accept: "text/html" } });
    await show(answer, { how, held }, url);
  } catch (error) {
    if ((error as Error).name !== "AbortError") location.assign(url);
  } finally {
    if (latest?.signal === signal) document.documentElement.classList.remove("turning");
  }
}

/** Sends a form as if the page did, and shows where it leads. What the server refuses, it says in a line. */
export async function send(form: HTMLFormElement, button: HTMLElement | null, held?: Element | null): Promise<void> {
  const body = new URLSearchParams(new FormData(form, button) as unknown as Record<string, string>);
  form.inert = true;
  try {
    const answer = await fetch(form.action, { method: "post", body, headers: { accept: "text/html" } });
    if (!answer.ok) {
      // It is refused because something is not any more as this screen shows it.
      await turn(location.href, { how: "stay" });
      return say(await answer.text());
    }
    form.reset();
    await show(answer, { how: "replace", held }, form.action);
  } catch {
    say(
      document.documentElement.lang === "ja"
        ? "送信できませんでした。通信を確かめてください。"
        : "Not sent. Is the network there?",
    );
  } finally {
    form.inert = false;
  }
}

async function show(answer: Response, { how, held }: Turn, asked: string): Promise<void> {
  const url = new URL(answer.url || asked, location.href);
  url.hash = new URL(asked, location.href).hash;
  const next = new DOMParser().parseFromString(await answer.text(), "text/html");
  const [from, to] = [app(), app(next)];
  // Somewhere else, as when one has to sign in again, or a newer version of the site.
  if (!isNear(url) || !from || !to || version(next) !== version(document)) return location.assign(url);
  phrases(to);
  document.title = next.title;
  if (how === "push") history.pushState(null, "", url);
  else if (how === "replace") history.replaceState(null, "", url);

  const top = held?.isConnected ? held.getBoundingClientRect().top : undefined;
  const change = () => {
    const place = placeKey(from);
    morph(from, to);
    openOne(from, to);
    if (place !== placeKey(from)) from.querySelector(".centre")?.scrollTo({ top: 0 });
    else if (top !== undefined && held!.isConnected) keepAt(held!, top);
    document.dispatchEvent(new Event("turned"));
  };
  if (sameSize(from, to) || !document.startViewTransition || calm.matches || innerWidth <= 700) return change();
  // Panes glide to their new size instead of jumping.
  const root = document.documentElement.classList;
  root.add("glide");
  const transition = document.startViewTransition(change);
  transition.ready.catch(() => {}); // The browser had something better to do.
  await transition.updateCallbackDone;
  void transition.finished.finally(() => root.remove("glide"));
}

const calm = matchMedia("(prefers-reduced-motion: reduce)");
const panesOf = (root: Element) => root.querySelector(".proj")?.className;
const sameSize = (from: Element, to: Element) => panesOf(from) === panesOf(to);
/** Of the scripts and the style: with another one, the page has to load anew. */
const version = (page: Document) =>
  all<HTMLScriptElement | HTMLLinkElement>("script[src], link[rel=stylesheet]", page)
    .map((file) => file.getAttribute("src") ?? file.getAttribute("href"))
    .join();
/** Another list, or another page in the centre, begins at its top. */
const placeKey = (root: Element) => root.querySelector<HTMLElement>(".centre")?.dataset["place"] ?? location.pathname;

/** Of things of which one is open at a time, the one that the server means, when none of those here is left. */
function openOne(from: Element, to: Element): void {
  for (const wanted of all<HTMLDetailsElement>("details[name][open]", to)) {
    const group = all<HTMLDetailsElement>(`details[name="${wanted.name}"]`, from);
    if (group.some((one) => one.open)) continue;
    const same = group.find((one) => one.dataset["key"] === wanted.dataset["key"]);
    if (same) same.open = true;
  }
}

function keepAt(element: Element, top: number): void {
  const pane = element.closest(".pane");
  if (pane) pane.scrollTop += element.getBoundingClientRect().top - top;
}

/** A line at the lower edge, for what no screen says. */
export function say(text: string): void {
  document.querySelector(".toast")?.remove();
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.role = "status";
  toast.append(Object.assign(document.createElement("p"), { textContent: text.trim().slice(0, 300) }));
  app()?.append(toast);
  document.dispatchEvent(new Event("turned"));
}
