import { all, csrf, type Field, find, make } from "../dom.browser.ts";
import { passDraftsOn } from "../drafts.browser.ts";
import { showPart } from "../go.browser.ts";
import type { Lang } from "../lang.ts";
import { movedTo } from "../moved.browser.ts";
import { type Answer, isSignedOut, pageOf, post, reach, sayWhy } from "../reach.browser.ts";
import { keepAsked } from "./asked.browser.ts";
import { keepScreen, type Look, screenBefore } from "./before.browser.ts";
import { chooseNext, chosenNext, standAs } from "./chosen.browser.ts";
import { keepFocus } from "./focus.browser.ts";
import { glide } from "./glide.browser.ts";
import { tickNext } from "./menus.browser.ts";
import { morph } from "./morph.browser.ts";
import { isAnswered, sendKey } from "./once.browser.ts";
import { sayLineOf } from "./said.browser.ts";
import { dropSheet, isSheetAStep, isSheetUp, keepSheet } from "./sheets.browser.ts";
import { keepSpots } from "./spots.browser.ts";
import { letGo, take } from "./taken.browser.ts";
import { keepLine, say } from "./toast.browser.ts";
import { mayLeaveFor, sayMoved, sayUnsent, takeLine } from "./unsent.browser.ts";
import { wait, waited } from "./waiting.browser.ts";
import { SCRIPT_WORDS } from "./words.ts";
import { arrived } from "./writing.browser.ts";

/**
 * Going from screen to screen without loading the page anew: the server draws the whole screen as always, and only what
 * differs in it changes here. Without this script the same links and forms load the same screens.
 */

const root = document.documentElement;
const t = SCRIPT_WORDS[root.lang as Lang];
const app = (from: ParentNode = document) => from.querySelector<HTMLElement>(".app");

/** The addresses of screens with this frame. A file is no screen. */
const FRAMED =
  /^\/(?:$|(?:pages|activity|notifications|search|new|account(?:\/phone-link(?:\/[\w-]+)?)?)$|(?:p|projects)\/|settings(?:\/|$)|issues(?:\/(?!files\/)|$)|a\/[0-9a-z]{16}(?:\/v\/\d+|\/diff|\/edit)?$)/;
/** Whether one can go from here to there without a page that loads. */
export const isNear = ({ origin, pathname }: URL): boolean =>
  !!app() && origin === location.origin && FRAMED.test(pathname);

/**
 * What was just done stands in an address for the server alone: a reload would say it again. So do the words that the
 * search has found in a page, which are shown to whoever comes from there, once (ui/screen.ts).
 */
function withoutDid(address: URL | string): URL {
  const url = new URL(address);
  for (const once of ["did", "find"]) if (url.searchParams.has(once)) url.searchParams.delete(once);
  return url;
}
history.replaceState(history.state, "", withoutDid(location.href));

/** The address without what only opens a sheet. */
const addressNow = () => location.pathname + location.search;
/** The one whose screen is shown, */
let shown = addressNow();
export const isShown = (): boolean => shown === addressNow();
/** and the one whose screen still stands in the window, until the panes begin to glide. */
let standing = shown;

/** What was asked for last. Only that is shown, whatever else comes back. */
let latest: { address: string; stop: AbortController } | undefined;
/**
 * `pressed` is what has asked for it, if the reader has: it looks pressed until the answer is there. Whoever waits long
 * for it can give it up (waiting.browser.ts): `givenUp` is called then.
 */
function ask(address: string, pressed?: Element | null, givenUp?: () => void): AbortSignal {
  latest?.stop.abort();
  const stop = new AbortController();
  latest = { address, stop };
  take(pressed);
  wait(givenUp ?? (() => stop.abort()));
  return stop.signal;
}
/** Another screen is on its way. */
export const isGoingOn = (): boolean => root.classList.contains("turning");
/** Where the reader will be, as soon as it is there. */
export const goingTo = (): string => (isGoingOn() ? latest!.address : location.href);
const isDone = (signal: AbortSignal) => {
  if (latest?.stop.signal !== signal) return;
  root.classList.remove("turning");
  letGo();
  waited();
  // What stands on a screen as if something had come already goes back, if that has not come by now.
  document.dispatchEvent(new Event("rested"));
};
/** Resolves when no other screen is on its way any more. */
const rest = (): Promise<unknown> =>
  isGoingOn() ? new Promise((done) => document.addEventListener("rested", done, { once: true })) : Promise.resolve();

/**
 * How a screen comes in the place of the one before: with a step in the history of the browser that leads back to that
 * one, without a step, as the way back itself (or forward again), or because something in it is new. For the last nobody
 * has asked: when it does not work, everything stays as it is.
 */
export type How = "push" | "replace" | "back" | "refresh";

/**
 * What a step in the history has with it: the address from which it was opened, where this script has added it. So what
 * is closed, given up or answered there leads back to that step, and not to a second one like it (`leadsBack`).
 */
interface Step {
  from?: string;
}
const stepNow = (): Step => (history.state as Step | null) ?? {};

/** Whether this step was opened from that address: going there is then the step back. */
export function leadsBack(address: URL | string): boolean {
  const { pathname, search } = new URL(address, location.href);
  return stepNow().from === pathname + search;
}

/**
 * Whether this step was opened from the screen of that address while something else stood beside it there. A round
 * through a form that was begun so ends at that step too, and what stood there has gone with it.
 */
export function beganBeside(address: URL | string): boolean {
  const { pathname } = new URL(address, location.href);
  const { from } = stepNow();
  if (from === undefined || pathname === location.pathname || leadsBack(address)) return false;
  return new URL(from, location.href).pathname === pathname;
}

let back: Promise<void> | undefined;
/** The browser is on its way to the step before, because something here has asked for that (`stepBack`). */
export const isSteppingBack = (): boolean => !!back;
/** Takes the step back, once however often it is asked for meanwhile. Resolves when the browser is there. */
export function stepBack(): Promise<void> {
  back ??= new Promise((done) => {
    const there = () => {
      back = undefined;
      done();
    };
    addEventListener("popstate", there, { once: true });
    history.back();
  });
  return back;
}

/**
 * `held` is an element whose place on the screen stays the same, as it is under the finger. `inPlace`: what comes is
 * gone to, and stands in the place of this step all the same, as it only changes what the step shows. `pressed` is what
 * the reader has pressed for it.
 */
export async function turn(
  address: string,
  how: How = "push",
  held?: Element | null,
  inPlace = false,
  pressed?: Element | null,
): Promise<void> {
  const signal = ask(address, pressed);
  const [at, folded] = [addressNow(), document.cookie];
  const before = how === "back" ? screenBefore(at) : undefined;
  if (before) await put(before, how, signal, held);
  if (signal.aborted) return;
  const isAsked = how !== "refresh" && !before;
  root.classList.toggle("turning", isAsked);
  try {
    const answer = await reach(address, { signal });
    // Whoever has gone forward again before the way back was there stays where they are.
    if (signal.aborted || (how === "back" && at !== addressNow())) return;
    // They have folded a pane meanwhile, and this one was drawn without knowing that.
    if (document.cookie !== folded) return turn(address, how, held, inPlace, pressed);
    if (!answer) return isAsked || lacksSomething() ? say(t.unreachable) : undefined;
    if (answer.moved) return isAsked ? leaveFor(answer.moved, address, how) : undefined;
    const isThere = answer.ok && isNear(answer.url);
    // The answer does not tell to which part of the screen the link leads.
    if (how === "push") answer.url.hash = new URL(address, location.href).hash;
    if (isThere || how !== "refresh") await show(answer, isThere && before ? "refresh" : how, signal, held, inPlace);
  } finally {
    isDone(signal);
  }
}

/** The site is somewhere else now. The reader goes on there, unless that would leave behind what they have written here. */
function leaveFor(moved: string, address: string, how: How): void {
  const there = movedTo(moved, address);
  if (!mayLeaveFor(moved, there)) return;
  if (how === "push") location.assign(there);
  else location.replace(there);
}

/** A screen that has come back from before lacks what only the server can say, such as where the files of a page are. */
export const lacksSomething = (): boolean => !!document.querySelector("[data-kept]");

/**
 * Sends a form as if the page did, and shows where it leads. What the server refuses, it says in a line. Another press
 * on the form does nothing until its answer is there, but for another value of a menu, or what is ticked in one by then:
 * that is sent then. Without an answer nobody knows whether the site has it: it goes with a key, which is the same when
 * the same is sent again (once.browser.ts), and what was written stays in the form, with a line that says so
 * (unsent.browser.ts).
 */
export async function send(form: HTMLFormElement, button: HTMLElement | null): Promise<void> {
  if (form.ariaBusy === "true") return void (chooseNext(form, button) || tickNext(form));
  const body = new URLSearchParams(new FormData(form, button) as unknown as Record<string, string>);
  const [from, gone] = [location.href, new AbortController()];
  // What was pressed looks so until the answer is there: the button, or the value of a menu that has closed with it.
  const signal = ask(from, standAs(form, button) ?? button, () => gone.abort());
  root.classList.add("turning");
  form.ariaBusy = "true";
  takeLine(form);
  body.set("once", sendKey(form.action, body));
  try {
    const answer = await post(form.action, (token) => {
      body.set("csrf", token);
      return { body, signal: gone.signal };
    });
    // The answer is there: what a script does next with the form finds neither it nor its button on their way.
    form.ariaBusy = null;
    letGo();
    // What something on the way answers in the place of the site tells nothing of what the site did.
    if (answer && answer.status < 500) isAnswered(form.action);
    if (answer?.moved || !answer || isSignedOut(answer)) {
      form.dispatchEvent(new Event("unsent", { bubbles: true })); // What shows already as if it were done goes back.
      // Whoever has gone on meanwhile hears of it on the screen that stands in the end.
      if (signal.aborted) await rest();
      return answer?.moved ? sayMoved(answer, form) : sayUnsent(answer, form, button, from);
    }
    if (answer.ok) arrived(form, body);
    if (answer.ok && !signal.aborted) return await show(answer, "replace", signal, form);
    if (answer.about) passDraftsOn(form);
    // It is refused because something is not any more as this screen shows it. Or they have gone on to another screen
    // meanwhile, and stay there: what has changed shows on that one too, as soon as it is there.
    const look = () => turn(location.href, "refresh");
    if (!signal.aborted || !isGoingOn()) await look();
    else document.addEventListener("turned", look, { once: true });
    // What was done is said where they are, as soon as that screen stands.
    if (answer.ok) return void rest().then(() => sayLineOf(answer));
    // The screen may go on by itself, as when what it showed is gone: the line is for the one that stands in the end.
    await rest();
    sayWhy(answer);
    form.dispatchEvent(new CustomEvent("refused", { bubbles: true, detail: answer.refused }));
  } finally {
    isDone(signal);
    const next = chosenNext(form);
    if (next && form.isConnected) void send(form, next);
  }
}

async function show(
  answer: Answer,
  how: How,
  signal: AbortSignal,
  held?: Element | null,
  inPlace = false,
): Promise<void> {
  const next = pageOf(answer.text);
  const url = withoutDid(answer.url);
  const to = app(next);
  const [files, wanted] = [filesOf(document), filesOf(next)];
  const isNewer = [...wanted].some(([name, address]) => (files.get(name) ?? address) !== address);
  // Somewhere else, as when one has to sign in again, or a newer version of the site.
  if (!isNear(url) || !to || isNewer) return how === "refresh" ? location.reload() : location.assign(answer.url);
  for (const [name, src] of wanted) if (!files.has(name)) document.head.append(make("script", { src }));
  find<HTMLMetaElement>('meta[name="csrf"]').content = csrf(next);
  // It ends where it began: the answer stands in the step from which this one was opened, and no second one like it.
  if (how === "replace" && !inPlace && beganBeside(url)) await stepBack();
  if ((how === "replace" || inPlace) && leadsBack(url)) await stepBack();
  if (signal.aborted) return;
  record(url, how, inPlace);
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
    const after = [keepAsked(held), keepFocus(to), keepSheet(how), keepSpots(how, held), keepLine(how === "refresh")];
    morph(from, to);
    for (const settle of after) settle();
    // On the way back a search is again as it was, also for whoever has not left its field.
    if (how === "back") for (const field of all<Field>("[data-live]", from)) field.form!.reset();
    document.dispatchEvent(new CustomEvent("turned", { detail: how }));
    // Only when it is gone to does the browser scroll to a part of the screen, and mark it (:target).
    if (how === "push" && location.hash) showPart(location.hash);
  };
  await glide(from, to, how, change);
}

/** Writes the address of the screen that comes into the history of the browser. */
function record(url: URL, how: How, inPlace: boolean): void {
  if (how !== "push" && how !== "replace") return;
  const isStep = how === "push" && !inPlace && url.href !== location.href;
  const from = addressNow();
  if (isStep && !isSheetUp()) {
    history.pushState({ from } satisfies Step, "", url);
    return;
  }
  if (how === "replace" && url.pathname === location.pathname) url.hash = location.hash;
  // The way back does not lead to a sheet: the screen that was chosen in one takes the place of its step.
  const step: Step = isStep && isSheetAStep() ? { from } : { from: stepNow().from };
  // What else the step has with it belongs to the screen that it shows, such as the place in a page.
  const kept = url.pathname === location.pathname ? (history.state as object | null) : null;
  history.replaceState(kept || step.from !== undefined ? { ...kept, ...step } : null, "", url);
}

/** The style and the scripts of a page, each with its address, which is another one as soon as the file is. */
const filesOf = (page: Document) =>
  new Map(
    all<HTMLScriptElement | HTMLLinkElement>("script[src], link[rel=stylesheet]", page).map((file) => {
      const address = file instanceof HTMLLinkElement ? file.href : file.src;
      return [new URL(address).pathname, address];
    }),
  );
