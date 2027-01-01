/** Lets this browser ring when something is urgent, as /assets/bell.js on the screen of the account (settings.ts). */
import { fromBase64url, hex, utf8 } from "../core/encoding.ts";
import { all, csrf, find, on } from "../ui/dom.browser.ts";
import type { Lang } from "../ui/lang.ts";
import { BELL_WORDS } from "./words.ts";

const t = BELL_WORDS[document.documentElement.lang as Lang];
const canRing = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** An iPhone and an iPad ring only for what stands on their home screen. The latter says that it is a Mac. */
const isApplesPhone =
  /iPhone|iPad/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

async function post<T>(url: string, body: object): Promise<T> {
  const headers = { "content-type": "application/json", "x-csrf": csrf() ?? "" };
  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
  const answer = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(answer.error || t.failed);
  return answer;
}

/** The subscription of this browser, if it has one. */
async function mine(): Promise<PushSubscription | null> {
  const worker = canRing ? await navigator.serviceWorker.getRegistration("/") : undefined;
  return (await worker?.pushManager.getSubscription()) ?? null;
}

const nameOf = async ({ endpoint }: PushSubscription): Promise<string> =>
  hex(new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(endpoint))));

/** Says which line of the list is this browser, which then need not be let ring again. */
async function markMine(): Promise<void> {
  const own = await mine();
  const tag = own && document.querySelector<HTMLElement>(`[data-bell="${await nameOf(own)}"]`);
  for (const button of all("[data-ring-here]")) button.hidden = !!tag;
  if (!tag) return;
  tag.textContent = t.here;
  tag.hidden = false;
}

async function ringHere(): Promise<void> {
  if (!canRing) throw new Error(isApplesPhone ? t.onHome : t.cannot);
  // Asked first: a browser takes the question only for an answer to the press.
  if ((await Notification.requestPermission()) !== "granted") throw new Error(t.denied);
  const { key } = await post<{ key: string }>("/account/bells/key", {});
  await navigator.serviceWorker.register("/sw.js");
  const { pushManager } = await navigator.serviceWorker.ready;
  // One from before may be for a key that the site has not any more.
  await (await pushManager.getSubscription())?.unsubscribe();
  const made = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromBase64url(key) });
  const { next } = await post<{ next: string }>("/account/bells", made.toJSON());
  location.assign(next);
}

on("click", "[data-ring-here]", async (button: HTMLButtonElement) => {
  const trouble = find("[data-ring-trouble]");
  trouble.textContent = "";
  button.disabled = true;
  try {
    await ringHere();
  } catch (error) {
    trouble.textContent = (error as Error).message || t.failed;
    button.disabled = false;
    button.focus();
  }
});

void markMine();
// The list may have come anew.
document.addEventListener("turned", () => void markMine());
