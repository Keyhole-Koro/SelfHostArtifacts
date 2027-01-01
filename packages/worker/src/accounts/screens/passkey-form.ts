import { asset } from "../../ui/assets.ts";
import { type Html, html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import type { Visit } from "../../ui/screen.ts";
import script from "../passkey.browser.ts?script";
import { COMING_IN } from "../words.ts";

/** A screen with such a form needs it. */
export const PASSKEY_SCRIPT = asset("passkey.js", script);

/**
 * A form that signs in with a passkey, or makes a new one. Our script gets the options from the site, asks the device, and
 * sends its answer. `instead` is where it goes when the browser cannot use passkeys of that host here. Before the script
 * is there the form does nothing: that is what "dialog" means outside of one.
 */
export const passkeyForm = (
  passkey: "login" | "register",
  { options, verify, instead }: { options: string; verify: string; instead?: string | undefined },
  inner: Piece,
): Html =>
  html`<form method="dialog" data-passkey="${passkey}" data-options="${options}" data-verify="${verify}"${instead && html` data-instead="${instead}"`}>${inner}<p class="trouble w" role="alert"></p></form>`;

/** What else there is for whoever signs in and has no passkey here. Our script opens it when the button has found none. */
export const noPasskey = ({ lang }: Visit, inner: Piece): Html =>
  html`<details id="no-passkey"><summary>${COMING_IN[lang].noPasskey}${icon("down", 16)}</summary>${inner}</details>`;
