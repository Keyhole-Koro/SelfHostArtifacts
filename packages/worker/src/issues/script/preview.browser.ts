/** A text as the site will show it, in the place of the field that it is written in. */
import { find } from "../../ui/dom.browser.ts";
import { ask } from "./site.browser.ts";

const fieldOf = (form: HTMLFormElement) => find<HTMLTextAreaElement>("textarea[data-upload]", form);

export async function togglePreview(button: HTMLButtonElement): Promise<void> {
  const form = button.form!;
  const field = fieldOf(form);
  const preview = find("[data-preview]", form);
  if (!preview.hidden) {
    leavePreview(form);
    field.focus();
    return;
  }
  const text = JSON.stringify({ text: field.value });
  const shown = await ask<{ html: string }>("/issues/preview", "application/json", text);
  if (!shown || !preview.hidden) return; // it is there already after a double click
  preview.innerHTML = shown.html;
  preview.hidden = false;
  field.hidden = true;
  changeLabel(button);
}

/** Back to the text, in a form that may have no preview. */
export function leavePreview(form: HTMLFormElement): void {
  const preview = form.querySelector<HTMLElement>("[data-preview]");
  if (!preview || preview.hidden) return;
  preview.hidden = true;
  fieldOf(form).hidden = false;
  changeLabel(find("[data-toggle-preview]", form));
}

/** The button says what it leads to, and has its other word in data-write. */
function changeLabel(button: HTMLElement): void {
  const now = button.textContent;
  button.textContent = button.dataset["write"]!;
  button.dataset["write"] = now;
}
