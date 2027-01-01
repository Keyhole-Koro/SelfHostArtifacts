/**
 * A field in which one writes is as high as its text, up to most of the window, also where the browser cannot do that by
 * itself. Whoever puts a text into a field calls fitAll().
 */
import { all, on } from "./dom.browser.ts";

const growsByItself = CSS.supports("field-sizing", "content");

export function fitAll(root: ParentNode): void {
  if (!growsByItself) all<HTMLTextAreaElement>("textarea", root).forEach(fit);
}

function fit(field: HTMLTextAreaElement): void {
  if (!field.offsetParent) return; // It cannot be seen yet, and has no height.
  field.style.height = "auto";
  const edges = field.offsetHeight - field.clientHeight;
  field.style.height = `${Math.min(field.scrollHeight + edges, innerHeight * 0.7)}px`;
}

/** Once on a screen (frame/writing.browser.ts): a field stays as high as what is written in it, or comes into sight in it. */
export function keepFit(): void {
  if (growsByItself) return;
  on("input", "textarea", fit);
  // This does not bubble.
  document.addEventListener("toggle", ({ target }) => fitAll(target as HTMLElement), true);
}
