/**
 * Threads that are settled while somebody reads them. The server draws what is settled folded away at the end of the
 * list (screens/page-talk.ts). A thread that stood open here and that somebody else has settled since stays where it
 * stood, with a line that says so, until the reader comes to the page the next time: the answer with which it was
 * settled is what they have waited for, and their own answer to it is read where they wrote it. One in which they have
 * begun to write is not folded away either.
 */
import { all, make } from "../../ui/dom.browser.ts";
import { isBegun } from "../../ui/drafts.browser.ts";
import type { Lang } from "../../ui/lang.ts";
import { PAGE_SCRIPT_WORDS } from "./words.ts";

const t = PAGE_SCRIPT_WORDS[document.documentElement.lang as Lang];

/** The thread stands outside of the fold, and the line above it says why. */
const HERE = "settled-now";
const LINE = "settled-line";

/** The page of which this is known. */
let path = "";
/** Its open threads as the server drew them last, the first one first. */
let open: string[] = [];
/** Those that were settled meanwhile, each with the threads that stood behind it then. */
const meanwhile = new Map<string, string[]>();
/** Those that the reader has settled: they go where they sent them. */
const theirs = new Set<string>();

document.addEventListener(
  "submit",
  ({ target }) => {
    const form = target as HTMLFormElement;
    const settled = /\/comments\/(\w+)\/resolve$/.exec(new URL(form.action, location.href).pathname);
    if (!settled) return;
    if (new FormData(form).get("resolved") === "0") theirs.delete(`c-${settled[1]}`);
    else theirs.add(`c-${settled[1]}`);
  },
  true,
);

const hasBegun = (thread: Element): boolean =>
  all<HTMLTextAreaElement>("textarea[data-draft]", thread).some((field) => isBegun(field.dataset["draft"]!));

/** After each time that the screen is drawn. */
export function keepSettled(): void {
  if (location.pathname !== path) {
    path = location.pathname;
    open = [];
    meanwhile.clear();
    theirs.clear();
  }
  const talk = document.querySelector<HTMLElement>(".panel .talk");
  if (!talk) return;
  for (const line of all(`:scope > .${LINE}`, talk)) line.remove();
  const fold = talk.querySelector<HTMLElement>(':scope > details.fold[data-key="settled"]');
  const folded = new Map((fold ? all(":scope > .comment", fold) : []).map((thread) => [thread.id, thread]));
  // Nothing was drawn anew: those that stand outside are still there.
  const outside = new Map(all(`:scope > .comment.${HERE}`, talk).map((thread) => [thread.id, thread]));
  const now = all(`:scope > .comment:not(.${HERE})`, talk).map(({ id }) => id);

  for (const id of [...meanwhile.keys()]) if (!folded.has(id) && !outside.has(id)) meanwhile.delete(id);
  for (const [at, id] of open.entries())
    if (folded.has(id) && !theirs.has(id) && !meanwhile.has(id)) meanwhile.set(id, open.slice(at + 1));
  for (const [id, thread] of folded)
    if (!meanwhile.has(id) && !theirs.has(id) && hasBegun(thread)) meanwhile.set(id, []);
  for (const id of theirs) meanwhile.delete(id);
  open = now;

  // The last of the list first: one above it finds it there.
  const last = [...meanwhile].sort(([, behind], [, other]) => behind.length - other.length);
  for (const [id, behind] of last) {
    const thread = folded.get(id) ?? outside.get(id);
    if (!thread) continue;
    const next = behind.map((other) => all(":scope > .comment", talk).find((one) => one.id === other)).find(Boolean);
    const before = next?.previousElementSibling?.matches(`.${LINE}`) ? next.previousElementSibling : next;
    if (folded.has(id)) talk.insertBefore(thread, before ?? fold);
    thread.classList.add(HERE);
    thread.before(make("p", { className: `event ${LINE}` }, t.settledMeanwhile));
  }
  for (const [id, thread] of outside) {
    if (meanwhile.has(id)) continue;
    thread.classList.remove(HERE);
    fold?.append(thread);
  }
}
