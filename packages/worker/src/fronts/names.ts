/** What the parts of a front are called where people read about them. For agents, steps.ts and told.ts name them. */
import { type FrontBlock, REGIONS, type Region, type Shape } from "@artifact/shared";
import type { Lang } from "../ui/lang.ts";
import { labelOf } from "./blocks/facts.ts";
import { isKnown } from "./check.ts";
import { titleOf } from "./regions.ts";
import { differences, factsIn, idsIn, movedIn, placeOf, written } from "./shape.ts";
import { FRONT_WORDS } from "./words.ts";

/** A block: its title; without one the names of its facts, or what such blocks do. */
export function nameOf(block: FrontBlock, lang: Lang): string {
  const { beside, move } = FRONT_WORDS[lang];
  const facts = block.show === "facts" && isKnown(block) ? block.items : [];
  const labels = beside(facts.map((fact) => labelOf(fact, lang)));
  const kind =
    block.show === "page" && Object.hasOwn(move.blocks, String(block.page)) ? String(block.page) : block.show;
  return titleOf(block, lang) || labels || move.blocks[kind] || block.id;
}

/** Parts (see `differences`) of a shape. */
export const namesOf = (shape: Shape, parts: readonly string[], lang: Lang): string[] =>
  parts.map((part) => {
    const { parts: t, move } = FRONT_WORDS[lang];
    const [what, name = ""] = part.split(":");
    if (what === "order") return t.order(move.regions[name as Region]);
    if (what !== "block") return what === "look" ? t.look : t.folds;
    const block = placeOf(shape, name)?.block;
    return block ? nameOf(block, lang) : t.lost;
  });

/** What stands in a shape, but not in the one `after`: blocks, facts of a block that stays, a sign and a colour. */
export const namesGone = (before: Shape, after: Shape, lang: Lang): string[] =>
  differences(before, after).flatMap((part) => {
    if (part === "look") return FRONT_WORDS[lang].parts.look;
    const [what, id = ""] = part.split(":");
    const was = what === "block" && placeOf(before, id)?.block;
    if (!was) return [];
    const is = placeOf(after, id)?.block;
    if (!is) return nameOf(was, lang);
    const left = factsIn(is).map(written);
    return factsIn(was).flatMap((fact) => (left.includes(written(fact)) ? [] : labelOf(fact, lang)));
  });

/** What is different in a shape from the one `before`, in a few lines: "Moved: Next up → Right". */
export function changesBetween(before: Shape, after: Shape, lang: Lang): string[] {
  const { parts: t, move } = FRONT_WORDS[lang];
  const name = (shape: Shape, id: string) => nameOf(placeOf(shape, id)!.block, lang);
  const became = new Map<string, string[]>();
  const add = (what: string, of: string) => became.set(what, [...(became.get(what) ?? []), of]);

  const parts = differences(before, after);
  for (const id of parts.flatMap((part) => (part.startsWith("block:") ? [part.slice("block:".length)] : []))) {
    const [was, is] = [placeOf(before, id), placeOf(after, id)];
    if (!is) add(t.gone, name(before, id));
    else if (!was) add(t.added, name(after, id));
    else {
      if (written(was.block) !== written(is.block)) add(t.changed, name(after, id));
      if (was.region !== is.region) add(t.moved, `${name(after, id)} → ${move.regions[is.region]}`);
    }
  }
  for (const region of REGIONS)
    for (const id of movedIn(idsIn(before, region), idsIn(after, region))) add(t.moved, name(after, id));
  if (parts.includes("look")) add(t.changed, t.look);
  for (const pane of ["left", "right"] as const) {
    const [was, is] = [before, after].map(({ folded = [] }) => folded.includes(pane));
    if (was !== is) add(is ? t.folded : t.unfolded, move.regions[pane]);
  }
  return [...became].map(([what, names]) => t.line(what, names));
}
