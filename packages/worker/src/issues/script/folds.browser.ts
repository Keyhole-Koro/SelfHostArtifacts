/** Which folds are open is the reader's affair: it stays so when a part of the page is replaced, and on later visits. */
import { all } from "../../ui/dom.browser.ts";
import { keep, kept } from "../../ui/kept.browser.ts";

/** The folds of a part by names that are the same in its next version: data-fold, or the words on it and a number. */
function foldsOf(part: Element): Map<string, HTMLDetailsElement> {
  const folds = new Map<string, HTMLDetailsElement>();
  const inside = all<HTMLDetailsElement>("details", part);
  for (const fold of part instanceof HTMLDetailsElement ? [part, ...inside] : inside) {
    const name = fold.dataset["fold"] ?? fold.querySelector("summary")?.textContent.trim() ?? "";
    let nth = 1;
    while (folds.has(`${name}#${nth}`)) nth++;
    folds.set(`${name}#${nth}`, fold);
  }
  return folds;
}

export function openAsBefore(part: Element, before: Element): void {
  const were = foldsOf(before);
  for (const [name, fold] of foldsOf(part)) fold.open = were.get(name)?.open ?? fold.open;
}

const nameOf = (fold: HTMLDetailsElement) => `issues:fold:${fold.dataset["fold"]}`;

/** Keeps how the reader leaves a fold that has a name (data-fold). It is about to change: this is their click on it. */
export const keepFold = (fold: HTMLDetailsElement): void => keep(nameOf(fold), fold.open ? "0" : "1");

export function restoreFolds(root: ParentNode): void {
  for (const fold of all<HTMLDetailsElement>("details[data-fold]", root)) {
    const open = kept(nameOf(fold));
    if (open) fold.open = open === "1";
  }
}
