/** Changes are sent in place, and the page is shown as it is after them. */
import { forgetDrafts } from "../../ui/drafts.browser.ts";
import { fitAll } from "../../ui/fit.browser.ts";
import { refusalWords } from "../../ui/refusal-words.ts";
import { refresh, show } from "./parts.browser.ts";
import { type Answer, reach } from "./site.browser.ts";
import { toast } from "./toast.browser.ts";

/** Sends a change that was made with `from`, a form or a control. Tells whether it is done. */
export async function change(url: string, data: URLSearchParams, from: HTMLElement): Promise<boolean> {
  const answer = await reach(url, { body: data });
  if (!answer) return false;
  const form = from instanceof HTMLFormElement ? from : undefined;
  if (!answer.ok) {
    refused(answer, form);
    return false;
  }
  if (form) finish(form);
  if (answer.url.pathname === location.pathname && document.querySelector("#live")) show(answer.text, from);
  else location.assign(answer.url);
  return true;
}

function refused({ status, text }: Answer, form?: HTMLFormElement): void {
  toast(refusalWords(status, text));
  // Somebody was faster: the page is brought up to date. So is the question that the person has just answered, and what
  // they wrote comes back with it, as a draft.
  if (status === 409) void refresh(form?.querySelector("[name=decides]") ? form : undefined).catch(() => {});
}

export async function sendForm(form: HTMLFormElement, by: HTMLElement | null): Promise<void> {
  if (form.classList.contains("busy")) return;
  form.classList.add("busy");
  try {
    const data = new URLSearchParams();
    for (const [name, value] of new FormData(form)) if (typeof value === "string") data.append(name, value);
    if (by instanceof HTMLButtonElement && by.name) data.append(by.name, by.value);
    await change(form.getAttribute("action")!, data, form);
  } finally {
    form.classList.remove("busy");
  }
}

/** What was written in a form has arrived: it is empty for the next time. */
function finish(form: HTMLFormElement): void {
  forgetDrafts(form);
  form.reset();
  fitAll(form);
}
