/**
 * Passkeys, as /assets/passkey.js: what a form does that signs in with one, or makes a new one (screens/passkey-form.ts).
 *
 * The site sends its options and gets the browser's answer as JSON, in which bytes are base64url. Browsers can turn the
 * one into the other themselves (parseCreationOptionsFromJSON, toJSON), but Safari only since 18.4, so we do it here.
 */
import { base64url, fromBase64url } from "../core/encoding.ts";
import { all, csrf, find, on } from "../ui/dom.browser.ts";
import type { Lang } from "../ui/lang.ts";
import { withPart } from "../ui/part.browser.ts";
import { PASSKEY_WORDS } from "./passkey-words.ts";

const t = PASSKEY_WORDS[document.documentElement.lang as Lang];

const text = (bytes: ArrayBuffer) => base64url(new Uint8Array(bytes));

async function signIn(options: string, verify: string): Promise<Next> {
  const asked = await post<PublicKeyCredentialRequestOptionsJSON>(options, {});
  const publicKey = {
    ...asked,
    challenge: fromBase64url(asked.challenge),
    allowCredentials: (asked.allowCredentials ?? []).map(withBytes),
  } as PublicKeyCredentialRequestOptions;
  const passkey = (await navigator.credentials.get({ publicKey })) as PublicKeyCredential;
  const { authenticatorData, signature, userHandle } = passkey.response as AuthenticatorAssertionResponse;
  const response = asJson(passkey, {
    authenticatorData: text(authenticatorData),
    signature: text(signature),
    userHandle: userHandle ? text(userHandle) : undefined,
  });
  return post(verify, { response });
}

/** For an account that is signed in, or for a new one with this name. */
async function register(options: string, verify: string, name?: string): Promise<Next> {
  const asked = await post<PublicKeyCredentialCreationOptionsJSON>(options, { name });
  const publicKey = {
    ...asked,
    challenge: fromBase64url(asked.challenge),
    user: { ...asked.user, id: fromBase64url(asked.user.id) },
    excludeCredentials: (asked.excludeCredentials ?? []).map(withBytes),
  } as PublicKeyCredentialCreationOptions;
  const passkey = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential;
  const made = passkey.response as AuthenticatorAttestationResponse;
  // A password manager that answers in the browser's place may have no getTransports.
  const response = asJson(passkey, {
    attestationObject: text(made.attestationObject),
    transports: made.getTransports?.(),
  });
  return post(verify, { name, response });
}

const withBytes = (known: PublicKeyCredentialDescriptorJSON) => ({ ...known, id: fromBase64url(known.id) });

const asJson = (passkey: PublicKeyCredential, response: object) => ({
  id: passkey.id,
  rawId: text(passkey.rawId),
  type: passkey.type,
  clientExtensionResults: passkey.getClientExtensionResults(),
  authenticatorAttachment: passkey.authenticatorAttachment ?? undefined,
  response: { clientDataJSON: text(passkey.response.clientDataJSON), ...response },
});

/** Where the site sends the person after it. */
interface Next {
  next: string;
}

/** What the site answers. It throws what the site says when it refuses. */
async function post<T>(url: string, body: object): Promise<T> {
  const headers = new Headers({ "content-type": "application/json" });
  const token = csrf();
  if (token) headers.set("x-csrf", token); // a page for people who are not signed in yet has none
  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) }).catch(() => {
    throw new Error(t.offline);
  });
  if (res.ok) return res.json();
  const { error }: { error?: string } = await res.json().catch(() => ({}));
  throw new Error(error || t.failed);
}

/** Goes on from the screen that asked for the passkey. That one is no step of the way: nothing leads back to it. */
function goTo({ next }: Next): void {
  const to = withPart(next);
  if (to.pathname === location.pathname && to.search === location.search) {
    // The page that is open already: to go to another "#" of it would not load it anew.
    history.replaceState(null, "", to);
    location.reload();
  } else location.replace(to);
}

function whatWentWrong({ name, message }: Error, login: boolean): string {
  if (name === "NotAllowedError" || name === "AbortError") return login ? t.notUsed : t.cancelled;
  if (name === "InvalidStateError") return t.held;
  return message;
}

/** Whether anything answers at the host of an address. What it says no other origin gets to see. */
const isThere = (address: string): Promise<boolean> =>
  fetch(new URL("/health", address), { mode: "no-cors", credentials: "omit", signal: AbortSignal.timeout(8000) }).then(
    () => true,
    () => false,
  );

on("submit", "form[data-passkey]", async (form: HTMLFormElement, event) => {
  event.preventDefault();
  const { passkey, options = "", verify = "", instead } = form.dataset;
  const login = passkey === "login";
  const name = new FormData(form).get("name")?.toString();
  const button = find<HTMLButtonElement>("button", form);
  const said = find(".trouble", form);
  // Of a site that has moved there may be several, and the browser asks for one passkey at a time.
  const setBusy = (is: boolean) => {
    for (const one of all<HTMLButtonElement>("form[data-passkey] button")) one.disabled = is;
  };
  setBusy(true);
  for (const one of all("form[data-passkey] .trouble")) one.textContent = "";
  try {
    if (!window.PublicKeyCredential) throw new Error(t.unknownHere);
    goTo(await (login ? signIn(options, verify) : register(options, verify, name)));
  } catch (error) {
    let why = error as Error;
    const isSilent = instead !== undefined && why.name === "SecurityError";
    if (isSilent) {
      // This browser uses no passkeys of a former host here. They can be used there.
      if (await isThere(instead)) return goTo({ next: instead });
      why = new Error(t.silent(new URL(instead).host));
    }
    said.textContent = whatWentWrong(why, login);
    setBusy(false);
    button.focus(); // which it has lost
    // Perhaps they have none on this device, or one of another host. What to do about that stands below.
    if (isSilent || said.textContent === t.notUsed) document.querySelector("#no-passkey")?.setAttribute("open", "");
  }
});

// Links that go on to where the person wanted to be take the part of that screen along too.
for (const link of all<HTMLAnchorElement>("a[data-part]")) link.href = withPart(link.href).href;
