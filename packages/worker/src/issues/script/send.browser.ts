/** Changes are sent in place, and the page is shown as it is after them. */
import { all, csrf, find, make } from "../../ui/dom.browser.ts";
import { baseOf, forgetDrafts } from "../../ui/drafts.browser.ts";
import { refusalWords } from "../../ui/refusal-words.ts";
import { fit } from "./fields.browser.ts";
import { refresh, show } from "./parts.browser.ts";
import { picturesArrived } from "./pictures.browser.ts";
import { leavePreview } from "./preview.browser.ts";
import { type Answer, reach } from "./site.browser.ts";
import { toast } from "./toast.browser.ts";

/** Sends a change that was made with `from`, a form or a control. Tells whether it is done. */
export async function change(url: string, data: URLSearchParams, from: HTMLElement): Promise<boolean> {
  const answer = await reach(url, { body: data });
  if (!answer) return false;
  const form = from instanceof HTMLFormElement ? from : undefined;
  if (!answer.ok) {
    await refused(answer, form);
    return false;
  }
  if (form) finish(form);
  if (answer.url.pathname === location.pathname && document.querySelector("#live")) show(answer.text, from);
  else location.assign(answer.url);
  return true;
}

async function refused({ status, text }: Answer, form?: HTMLFormElement): Promise<void> {
  const outdated = status === 409;
  const base = form && baseOf(form);
  if (outdated && base) await showTheirs(form, base);
  else toast(refusalWords(status, text));
  // Somebody was faster: the page is brought up to date. So is the question that the person has just answered, and what
  // they wrote comes back with it, as a draft.
  if (outdated) void refresh(form?.querySelector("[name=decides]") ? form : undefined).catch(() => {});
}

export async function sendForm(form: HTMLFormElement, by: HTMLElement | null): Promise<void> {
  if (form.classList.contains("busy")) return;
  form.classList.add("busy");
  try {
    await picturesArrived();
    const data = new URLSearchParams();
    for (const [name, value] of new FormData(form)) if (typeof value === "string") data.append(name, value);
    if (by instanceof HTMLButtonElement && by.name) data.append(by.name, by.value);
    await change(form.getAttribute("action")!, data, form);
  } finally {
    form.classList.remove("busy");
  }
}

/** Ticks a box in a description, for everybody; or not, when that did not work. */
export async function tick(box: HTMLInputElement): Promise<void> {
  const { box: line = "", text = "" } = box.dataset;
  const data = new URLSearchParams({ csrf: csrf(), line, text, done: box.checked ? "1" : "0" });
  box.disabled = true;
  if (!(await change(`/issues/${find("#live").dataset["issue"]}/box`, data, box))) box.checked = !box.checked;
  box.disabled = false;
}

/** What was written in a form has arrived: it is folded, or empty for the next time. */
function finish(form: HTMLFormElement): void {
  forgetDrafts(form);
  const fold = form.closest<HTMLDetailsElement>("details.edit, details.pick");
  if (fold) fold.open = false;
  if (!fold && !form.hasAttribute("data-clear")) return;
  form.reset();
  leavePreview(form);
  all<HTMLTextAreaElement>("textarea", form).forEach(fit);
}

/** Forgets what was written. The button that does this resets the form by itself. */
export function giveUp(cancel: HTMLButtonElement): void {
  const form = cancel.form!;
  forgetDrafts(form);
  form.querySelector(".clash")?.remove();
  leavePreview(form);
  cancel.closest("details")!.open = false;
}

const CLASH =
  "Somebody changed the same place while you were writing. This is what the description says now. Take over what you " +
  "need: Save replaces it with your text.";

/** Shows what somebody else has made of the description meanwhile, for the person to join both. */
async function showTheirs(form: HTMLFormElement, base: HTMLTextAreaElement): Promise<void> {
  const theirs = await descriptionNow().catch(() => undefined);
  if (theirs === undefined) {
    toast("The description changed meanwhile. Copy your text and reload the page.");
    return;
  }
  base.value = theirs;
  form.querySelector(".clash")?.remove();
  const clash = make("div", { className: "clash" }, make("p", {}, CLASH), make("pre", {}, theirs));
  find("textarea[name=body]", form).after(clash);
  clash.scrollIntoView({ block: "nearest" });
}

async function descriptionNow(): Promise<string | undefined> {
  const page = await (await fetch(location.pathname)).text();
  const doc = new DOMParser().parseFromString(page, "text/html");
  return doc.querySelector<HTMLTextAreaElement>("textarea[name=base]")?.value;
}
