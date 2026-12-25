import { all, make } from "../../ui/dom.browser.ts";

let leaving: number | undefined;

/** Says something at the bottom of the window for as long as it takes to read. A link stays until it is followed. */
export function toast(text: string, href?: string): void {
  clearTimeout(leaving);
  for (const earlier of all(".toast")) earlier.remove();
  const said = href ? make("a", { href }, text) : make("div", {}, text);
  said.className = "toast";
  said.role = "status";
  document.body.append(said);
  if (!href) leaving = setTimeout(() => said.remove(), Math.max(4000, text.length * 65));
}
