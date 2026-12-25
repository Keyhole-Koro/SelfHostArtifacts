/**
 * Passkeys, as /assets/passkey.js. A button signs in with one, or makes a new one:
 *
 *     <button data-passkey="login" data-options="…" data-verify="…">
 *     <button data-passkey="register" data-options="…" data-verify="…" data-name-input="#name">
 *
 * The site sends its options and gets the browser's answer as JSON, in which bytes are base64url. Browsers can turn the
 * one into the other themselves (parseCreationOptionsFromJSON, toJSON), but Safari only since 18.4, so we do it here.
 */
import { base64url, fromBase64url } from "../core/encoding.ts";
import { all, csrf, find, make } from "../ui/dom.browser.ts";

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
  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
  if (res.ok) return res.json();
  const { error }: { error?: string } = await res.json().catch(() => ({}));
  throw new Error(error || "Something went wrong. Try again.");
}

function goTo({ next }: Next): void {
  const to = new URL(next, location.href);
  if (to.pathname === location.pathname && to.search === location.search) {
    // The page that is open already: to go to another "#" of it would not load it anew.
    history.replaceState(null, "", to);
    location.reload();
  } else location.assign(to);
}

function whatWentWrong({ name, message }: Error, login: boolean): string {
  if (name === "NotAllowedError" || name === "AbortError")
    return login
      ? "No passkey was used. If you have none for this site yet, see below for how to get one."
      : "Cancelled. Try again when you are ready.";
  if (name === "InvalidStateError")
    return "This device or password manager already holds a passkey for you. Add one from another device instead.";
  return message;
}

function tell(button: HTMLButtonElement, message: string): void {
  const place = button.parentElement!;
  let said = place.querySelector(".passkey-error");
  if (!said) {
    said = make("p", { className: "passkey-error", role: "alert" });
    place.append(said);
  }
  said.textContent = message;
}

for (const button of all<HTMLButtonElement>("[data-passkey]"))
  button.addEventListener("click", async () => {
    const { passkey, options = "", verify = "", nameInput } = button.dataset;
    const login = passkey === "login";
    const name = nameInput && find<HTMLInputElement>(nameInput).value.trim();
    button.disabled = true;
    try {
      if (!window.PublicKeyCredential) throw new Error("This browser does not support passkeys.");
      goTo(await (login ? signIn(options, verify) : register(options, verify, name)));
    } catch (error) {
      tell(button, whatWentWrong(error as Error, login));
      button.disabled = false;
    }
  });
