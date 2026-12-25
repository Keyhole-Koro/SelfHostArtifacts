/**
 * What the screen of somebody does who gets a secret (screen.ts), as /assets/secret.js.
 *
 * One browser alone can read a secret: the first to claim its link, with the public half of a key that never leaves it.
 * The key stays in IndexedDB for more visits in the same browser. Any other browser learns that it came too late.
 * What the sender wrote is shown as text, never as HTML.
 */
import type { SecretEnvelope, SecretItem, SecretPlaintext, SecretShareEnvelope, SecretStatus } from "@artifact/shared";
import {
  fingerprint,
  linkKey,
  makeKeys,
  openEnvelope,
  openShare,
  type RecipientKeys,
  SECRET_LINK_KEY,
  type WebCryptoKey,
} from "@artifact/shared/secret-crypto";
import { find, make } from "../ui/dom.browser.ts";
import type { Lang } from "../ui/lang.ts";
import { SECRET_SCRIPT_WORDS } from "./secret-words.ts";

const sheet = find("#secret");
const { id = "", mode, status, key = null } = sheet.dataset;
const t = SECRET_SCRIPT_WORDS[document.documentElement.lang as Lang];

type Reason = "gone" | "otherBrowser" | "storage" | "linkBroken" | "notOpened";

/** It ends here, and one of the words tells the person why. */
class NothingToShow extends Error {
  readonly reason: Reason;
  constructor(reason: Reason) {
    super(reason);
    this.reason = reason;
  }
}

// --- The two ways ---

/** A request: this browser gets ready for the secret at once, and waits until the sender has put it. */
async function receiveRequested(standing: Standing): Promise<void> {
  let keys = await keptKeys();
  if (standing.status === "waiting") {
    keys ??= await keep(await newKeys());
    standing = await claim(keys);
  }
  const mine = await onlyMine(keys, standing);
  // The sender can ask for these digits, to be sure that this is the browser of the right person.
  if (standing.status === "claimed") find(".code", sheet).textContent = await fingerprint(mine.publicKey);
  while (standing.status === "claimed") {
    await new Promise((goOn) => setTimeout(goOn, 5000));
    standing = await ask().catch((error) => {
      if (error instanceof NothingToShow) throw error;
      return standing; // The network is away for a moment, as when a phone wakes up.
    });
  }
  showItems(await openSealed(mine));
}

/** A share: the secret is there already, and the key to it in the part of the link after "#", which stays here. */
async function receiveShared(standing: Standing): Promise<void> {
  let keys = await keptKeys();
  if (standing.status === "waiting") {
    const linkSecret = location.hash.slice(1);
    if (!SECRET_LINK_KEY.test(linkSecret)) throw new NothingToShow("linkBroken");
    // Programs open links too, to show a preview of them, so nothing is claimed before somebody presses the button.
    await pressed(find<HTMLButtonElement>("button", sheet));
    keys = await keep({ ...(keys ?? (await newKeys())), shareKey: await linkKey(linkSecret) });
    standing = await claim(keys);
  }
  // Not earlier: until the link is claimed with keys that are kept, only the address has what opens the secret.
  history.replaceState(null, "", location.pathname + location.search);
  showItems(await openSealed(await onlyMine(keys, standing)));
}

/** The keys, if the link was claimed with them. Others are of no use any more. */
async function onlyMine(keys: KeptKeys | undefined, { public_key }: Standing): Promise<KeptKeys> {
  if (keys && keys.publicKey === public_key) return keys;
  if (keys) await forgetKeys();
  throw new NothingToShow("otherBrowser");
}

async function openSealed(keys: KeptKeys): Promise<SecretItem[]> {
  const { envelope } = await answer<{ envelope: SecretEnvelope }>("/sealed");
  try {
    const { items } = keys.shareKey
      ? await openShare(keys.shareKey, await openEnvelope<SecretShareEnvelope>(keys, id, envelope))
      : await openEnvelope<SecretPlaintext>(keys, id, envelope);
    return items;
  } catch {
    throw new NothingToShow("notOpened");
  }
}

// --- The site ---

/** Where the secret stands, and the browser that has claimed it. */
interface Standing {
  status: SecretStatus;
  public_key: string | null;
}

const link = location.pathname.replace(/\/+$/, "");

/** It is the link that counts here, and not who is signed in: no cookies. */
async function answer<T>(step: string): Promise<T> {
  const res = await fetch(link + step, { credentials: "omit", cache: "no-store" });
  if (res.status === 404) throw new NothingToShow("gone");
  if (!res.ok) throw new Error(`The site answered with ${res.status}.`);
  return res.json();
}

const post = (step: string, body: object) =>
  fetch(link + step, {
    method: "POST",
    credentials: "omit",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const ask = () => answer<Standing>("/state");

async function claim({ publicKey }: KeptKeys): Promise<Standing> {
  const { ok, status } = await post("/claim", { public_key: publicKey });
  // 409: it is claimed already, which may have been by this browser, when the answer to an earlier try was lost.
  if (!ok && status !== 409) throw new Error("The link was not claimed.");
  return ask();
}

// --- The key, which only this browser has ---

interface KeptKeys extends RecipientKeys {
  id: string;
  created_at: string;
  /** What became of the part of a shared link after its "#". */
  shareKey?: WebCryptoKey;
}

const newKeys = async (): Promise<KeptKeys> => ({ id, ...(await makeKeys()), created_at: new Date().toISOString() });

const keptKeys = () => inStore<KeptKeys | undefined>("readonly", (store) => store.get(id));

/** Resolves when the keys are safe. Only then may the site hear of them, for a link can be claimed only once. */
async function keep(keys: KeptKeys): Promise<KeptKeys> {
  await inStore("readwrite", (store) => store.put(keys));
  return keys;
}

const forgetKeys = () => inStore("readwrite", (store) => store.delete(id)).catch(() => {});

async function inStore<T>(mode: IDBTransactionMode, use: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  let db: IDBDatabase | undefined;
  try {
    db = await openDatabase();
    const transaction = db.transaction("keys", mode);
    const request = use(transaction.objectStore("keys"));
    await new Promise((done, failed) => {
      transaction.oncomplete = done;
      transaction.onabort = failed;
    });
    return request.result;
  } catch {
    throw new NothingToShow("storage"); // a private window, or a browser that keeps nothing for sites
  } finally {
    db?.close();
  }
}

const openDatabase = () =>
  new Promise<IDBDatabase>((opened, failed) => {
    const request = indexedDB.open("artifact-secrets", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("keys", { keyPath: "id" });
    request.onsuccess = () => opened(request.result);
    request.onerror = failed;
  });

// --- What the person sees ---

const button = (className: string, text: string, onclick: () => unknown) =>
  make("button", { type: "button", className: `btn ${className}`, onclick }, text);

/** Resolves when the button is pressed, which then rests. */
const pressed = (button: HTMLButtonElement) =>
  new Promise<void>((goOn) => {
    button.onclick = () => {
      button.disabled = true;
      goOn();
    };
  });

/** In place of all that stood there. Whoever goes from thing to thing with the keyboard goes on from here. */
function show(...parts: Node[]): void {
  sheet.replaceChildren(...parts);
  sheet.focus();
}

const says = (text: string) => make("p", {}, make("span", { className: "w" }, text));
const acts = (...buttons: HTMLElement[]) => make("div", { className: "acts" }, ...buttons);

function showItems(items: SecretItem[]): void {
  const trouble = make("p", { className: "trouble", role: "alert" });
  const done = button("go", t.done, async () => {
    done.disabled = true;
    trouble.textContent = "";
    const received = await post("/received", {}).catch(() => undefined);
    if (!received?.ok && received?.status !== 404) {
      trouble.textContent = t.notDone;
      done.disabled = false;
      done.focus(); // which it has lost
      return;
    }
    await forgetKeys();
    end(t.finished);
  });
  show(says(t.ready), make("ul", {}, ...items.map(itemRow)), trouble, acts(done));
}

/** What stands under the sheet is about a link that works. */
function end(text: string): void {
  show(says(text));
  document.querySelector(".alone > .soft")?.remove();
}

const DOTS = "••••••••";

function itemRow({ name, value }: SecretItem): HTMLLIElement {
  let isOpen = false;
  const shown = make("pre", {}, DOTS);
  const toggle = button("flat", t.show, () => reveal(!isOpen));
  function reveal(on: boolean): void {
    isOpen = on;
    shown.textContent = on ? value : DOTS;
    toggle.textContent = on ? t.hide : t.show;
  }
  const copy = button("flat", t.copy, async () => {
    try {
      await navigator.clipboard.writeText(value);
      copy.textContent = t.copied;
      setTimeout(() => (copy.textContent = t.copy), 1500);
    } catch {
      reveal(true); // so that it can be copied by hand
    }
  });
  return make("li", {}, make("b", {}, name), toggle, copy, shown);
}

// --- What happens on the page ---

// The whole link in place of one that was cut off, in the same window: only what stands after its "#" is another then.
addEventListener("hashchange", () => location.reload());

const receive = mode === "share" ? receiveShared : receiveRequested;
receive({ status: status as SecretStatus, public_key: key }).catch((error) => {
  const reason = error instanceof NothingToShow ? error.reason : "error";
  if (reason === "error") show(says(t.error), acts(button("go", t.again, () => location.reload())));
  else if (reason === "storage" || reason === "linkBroken") show(says(t[reason]));
  else end(t[reason]);
});
