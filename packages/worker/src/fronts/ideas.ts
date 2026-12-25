/** What agents think of by themselves: what such an idea is about, and what of it stands on a front. */
import type { Fact, FrontBlock, FrontStep, Region, Shape, Where } from "@artifact/shared";
import { differences, factsIn, idsIn, type Placed, placeOf, written } from "./shape.ts";
import { patchTo } from "./steps.ts";

/**
 * What a change is about: a text for each of the smallest things that it does. An idea that comes again has the same ones
 * whatever it is called by then, while a no to one thing about a block says nothing about the others.
 */
export function ideaOf(before: Shape, after: Shape): string[] {
  return differences(before, after).flatMap((part) => {
    const [what, name = ""] = part.split(":");
    if (what === "order") return `${part} ${idsIn(after, name as Region)}`;
    if (what === "folded") return `${part} ${after.folded?.toSorted() ?? ""}`;
    if (what === "look") return textsOf(patchTo(before.look ?? {}, after.look ?? {}));

    const [was, is] = [placeOf(before, name), placeOf(after, name)];
    if (was && is && was.block.show === is.block.show) return changesOf(part, was, is);
    return [...(was ? [`${part} is gone`] : []), ...(is ? shownBy(is.block) : [])];
  });
}

/** What a new block shows, whatever its name, and however much of it, in which order and with which fields. */
function shownBy(block: FrontBlock): string[] {
  if (block.show === "facts") return factsIn(block).map(factText);
  const { id, title, limit, sort, fields, where, ...shows } = block as Extract<FrontBlock, { show: "list" }>;
  return [written({ ...shows, where: rowsWith(where) })];
}

function changesOf(part: string, was: Placed, is: Placed): string[] {
  const { items, ...words } = patchTo(was.block, is.block);
  const [had, has] = [factsIn(was.block).map(factText), factsIn(is.block).map(factText)];
  const added = has.filter((fact) => !had.includes(fact));
  const gone = had.filter((fact) => !has.includes(fact));
  const others = [
    ...(was.region === is.region ? [] : [`in ${is.region}`]),
    ...textsOf(words),
    ...gone.map((fact) => `without ${fact}`),
    // The same facts in other words, or in another order.
    ...(items && !added.length && !gone.length ? textsOf({ items }) : []),
  ];
  // A fact is the same one in whatever block it stands.
  return [...added, ...others.map((text) => `${part} ${text}`)];
}

const textsOf = (words: object): string[] => Object.entries(words).map(([word, value]) => `${word} ${written(value)}`);

/** What a fact says, whatever it is called: what it counts, where it leads, or else its name. */
function factText({ of, take, where, link, label, text }: Fact): string {
  if (of) return `fact ${written({ of, take, where: rowsWith(where) })}`;
  return `fact ${link?.replace(/[?#].*/, "") ?? label ?? text}`;
}

/** The same for "todo" and ["todo"], and in whatever order the values stand. */
const rowsWith = (where: Where = {}): Where =>
  Object.fromEntries(Object.entries(where).map(([field, values]) => [field, [values].flat().toSorted()]));

/**
 * Whether all that a change does is to put one thing where nothing else has to move for it: a block at the end of a region
 * in use, a fact at the end of the header or the footer, a sign and a colour for a project that has none.
 */
export function onlyAdds(before: Shape, after: Shape): boolean {
  const [part, ...more] = differences(before, after);
  if (part === "look" && !more.length) return !before.look;
  if (more.length || !part?.startsWith("block:")) return false;
  const id = part.slice("block:".length);
  const [was, is] = [placeOf(before, id), placeOf(after, id)];
  if (!is) return false;
  const { region, block } = is;
  const outside = region === "header" || region === "footer";

  if (was) {
    // One more fact after those that stand there.
    if (!outside || was.region !== region || block.show !== "facts") return false;
    return written({ ...block, items: block.items.slice(0, -1) }) === written(was.block);
  }
  if (idsIn(after, region).at(-1) !== id) return false;
  if (outside) return block.show === "facts" && block.items.length === 1;
  return idsIn(before, region).length > 0;
}

/**
 * The steps that take out of a shape what an agent has added by itself, by the one step that it took (`onlyAdds`), and
 * wherever it stands by now. None when nothing of it is left.
 */
export function stepsWithout(shape: Shape, [added]: readonly FrontStep[]): FrontStep[] {
  if (!added) return [];
  if ("look" in added) {
    const gave = Object.entries(added.look).map(String);
    const has = Object.entries(shape.look ?? {});
    const left = has.filter((word) => !gave.includes(String(word)));
    return left.length === has.length ? [] : [{ look: Object.fromEntries(left) }];
  }
  if (!("put" in added)) return [];
  const { id, show, items } = added.put as { id: string; show?: string; items?: Fact[] };
  const block = placeOf(shape, id)?.block;
  if (!items) return block?.show === show ? [{ take_out: id }] : [];
  // Of a block that was there before, only the last fact is new.
  const [others, gave] = show ? [[], items] : [items.slice(0, -1), items.slice(-1)];
  const has = factsIn(block);
  const left = gave.reduce((facts, fact) => withoutFact(facts, fact, others), has);
  if (left.length === has.length) return [];
  return [left.length ? { put: { id, items: [...left] } } : { take_out: id }];
}

/**
 * Facts without the one that was `added` to `others`: the very same, or else the last that says the same by another name.
 * All of them when no more say so than did before, since those are not the agent's.
 */
function withoutFact(facts: readonly Fact[], added: Fact, others: readonly Fact[]): readonly Fact[] {
  const isLike = ({ label: _, ...fact }: Fact) => written(fact) === written({ ...added, label: undefined });
  if (facts.filter(isLike).length <= others.filter(isLike).length) return facts;
  const same = facts.findLastIndex((fact) => written(fact) === written(added));
  return facts.toSpliced(same < 0 ? facts.findLastIndex(isLike) : same, 1);
}
