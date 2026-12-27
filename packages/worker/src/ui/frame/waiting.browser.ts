/**
 * A press that waits says so after a moment, in the line at the lower edge, and can be given up there. Until then the
 * thing pressed shows that it was taken (taken.browser.ts). The line stays for as long as the waiting does.
 */
import { make } from "../dom.browser.ts";
import type { Lang } from "../lang.ts";
import { say, toast } from "./toast.browser.ts";
import { SCRIPT_WORDS } from "./words.ts";

const root = document.documentElement;
const t = SCRIPT_WORDS[root.lang as Lang];

/** After so long a line says that it is still tried. */
const AFTER = 5000;

let soon: ReturnType<typeof setTimeout> | undefined;
let line: Element | null = null;

/** Something is on its way from now on. `giveUp` ends the waiting for it. What nobody has asked for says nothing. */
export function wait(giveUp: () => void): void {
  waited();
  soon = setTimeout(() => {
    if (!root.classList.contains("turning")) return;
    say(t.slow, make("button", { type: "button", onclick: giveUp }, t.giveUp));
    line = document.querySelector(".toast");
    line?.setAttribute("data-stays", "");
    toast();
  }, AFTER);
}

/** It is there, or it does not come. */
export function waited(): void {
  clearTimeout(soon);
  line?.remove();
  line = null;
}
