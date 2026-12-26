/**
 * What a page becomes while somebody changes its files (preview.html, which ../preview.ts makes). The screen around this
 * sends their texts, and each time the page is put together anew, in a frame of its own. Until it is there, the one
 * before stays in sight.
 */
import { make } from "../../ui/dom.browser.ts";
import { jsonInScript } from "../../ui/inline.ts";
import { hear, tell, tokenIn } from "../frame/line.browser.ts";
import { inAddress } from "../links.ts";
import { arrived } from "../messages.ts";
import inPage from "./in-page.browser.ts?script";
import { pageWith, type Texts } from "./page-with.ts";

/** A page that waits for something is shown without it after this time. */
const PATIENCE = 1500;

const token = tokenIn(location.pathname);
const root = `${location.origin}/c/${token}/`;

/** The page that is in sight, and the one that is on its way. */
let shown: HTMLIFrameElement | undefined;
let coming: HTMLIFrameElement | undefined;
let waiting: ReturnType<typeof setTimeout> | undefined;
/** Which file they show, and how far each of these was scrolled. */
let now = "";
const scrolled = new Map<string, number>();

function draw(page: string, texts: Texts): void {
  const others = Object.entries(texts).filter(([path]) => path !== page);
  const changed = Object.fromEntries(others.map(([path, text]) => [root + inAddress(path), text]));
  const first = `<script>(() => {\nconst CHANGED = ${jsonInScript(changed)};\n${inPage}})();</script>`;
  coming?.remove();
  clearTimeout(waiting);
  now = page;
  coming = make("iframe", { title: document.title, srcdoc: pageWith(page, texts, root, first) });
  coming.setAttribute("sandbox", "allow-scripts allow-forms");
  // Nothing in it takes the focus as it begins.
  coming.inert = true;
  document.body.prepend(coming);
  waiting = setTimeout(show, PATIENCE);
}

/** Puts the one that was on its way in the place of the other, scrolled as far. */
function show(): void {
  const next = coming;
  if (!next) return;
  clearTimeout(waiting);
  coming = undefined;
  next.contentWindow!.postMessage({ type: "artifact:spot", y: scrolled.get(now) }, "*");
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      shown?.remove();
      next.inert = false;
      shown = next;
    }),
  );
}

hear("artifact:preview", ({ page, texts }) => {
  if (typeof page === "string" && typeof texts === "object" && texts) draw(page, texts as Texts);
});

window.addEventListener("message", ({ source, data }) => {
  const message = arrived(data);
  if (!message) return;
  if (source === coming?.contentWindow && message.type === "artifact:ready") show();
  if (source !== shown?.contentWindow) return;
  const { type, y, words, at, before } = message;
  if (type === "artifact:spot" && typeof y === "number") scrolled.set(now, y);
  // The page can say so by itself, and would turn the code under the hands of whoever writes there.
  if (type !== "artifact:pressed" || !navigator.userActivation.isActive) return;
  if (typeof words === "string" && typeof at === "number" && typeof before === "number")
    tell({ type, words, at, before });
});

tell({ type: "artifact:ready", token });
