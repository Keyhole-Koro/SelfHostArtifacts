/** What single fields do for whoever writes in them. */
import { find } from "../../ui/dom.browser.ts";
import { keyFor } from "./rules.ts";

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
