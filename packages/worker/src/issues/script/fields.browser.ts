/** What single fields do for whoever writes in them. */
import { find } from "../../ui/dom.browser.ts";
import { keyFor } from "./rules.ts";

export type Field = HTMLInputElement | HTMLTextAreaElement;

const growsByItself = CSS.supports("field-sizing", "content");

/** Makes a field as high as its text, up to most of the window. */
export function fit(field: HTMLTextAreaElement): void {
  if (growsByItself || !field.offsetParent) return; // or it cannot be seen yet, and has no height
  field.style.height = "auto";
  field.style.height = `${Math.min(field.scrollHeight + 2, innerHeight * 0.7)}px`;
}

/** Fills the list of a field for an issue's key, the first time that somebody goes there. */
export async function offerIssues(field: HTMLInputElement): Promise<void> {
  if (field.dataset["ready"]) return;
  field.dataset["ready"] = "1";
  try {
    const res = await fetch(`/issues/options?project=${encodeURIComponent(field.dataset["options"]!)}`);
    const { issues }: { issues: { key: string; title: string }[] } = await res.json();
    const others = issues.filter(({ key }) => key !== find("#live").dataset["issue"]);
    field.list!.replaceChildren(...others.map(({ key, title }) => new Option("", `${key} ${title}`)));
  } catch {
    delete field.dataset["ready"]; // the next time, then
  }
}

/** Gives the project that is being named a key, as long as the person has not written another one. */
export function suggestKey(project: HTMLInputElement): void {
  const key = find<HTMLInputElement>("[name=key]", project.form!);
  if (key.value && key.value !== key.dataset["guess"]) return;
  const known = [...project.list!.options].find(({ value }) => value === project.value);
  key.value = known?.dataset["key"] ?? keyFor(project.value);
  key.dataset["guess"] = key.value;
}
