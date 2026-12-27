/**
 * What a form has done is said by the screen that it leads to, in the line at the lower edge (`toast` in ui/parts.ts).
 * Whoever has gone on before the answer came never sees that screen: its line is said where they are now.
 */
import { all } from "../dom.browser.ts";
import { type Answer, pageOf } from "../reach.browser.ts";
import { toast } from "./toast.browser.ts";

export function sayLineOf(answer: Answer): void {
  const line = pageOf(answer.text).querySelector(".toast");
  const app = document.querySelector(".app");
  if (!line || !app) return;
  // What takes it back leads to the screen that is there, which says so then: nobody is brought back for it.
  for (const back of all<HTMLInputElement>("input[name=back]", line)) {
    const did = new URL(back.value, location.href).searchParams.get("did");
    const here = new URL(location.href);
    if (!did) continue;
    here.searchParams.set("did", did);
    back.value = here.pathname + here.search;
  }
  document.querySelector(".toast")?.remove();
  app.append(document.adoptNode(line));
  document.dispatchEvent(new Event("said"));
  toast();
}
