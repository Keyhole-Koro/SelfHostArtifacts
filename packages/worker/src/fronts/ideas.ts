/** What agents think of by themselves: what such an idea is about, and what of it stands on a front. */
import type { Fact, FrontBlock, FrontStep, Region, Shape } from "@artifact/shared";
import { blocksOf, differences, factsIn, idsIn, type Placed, placeOf, written } from "./shape.ts";
import { patchTo } from "./steps.ts";

/**
 * One of the smallest things that a change does, in the words of a front: a block by what it shows, a fact by what it says,
 * `{ "block": "work", "title": "At sea" }`, or something of this that goes: `{ "without": … }`.
 */
export type Part = Record<string, unknown>;

/**
 * What a change is about. An idea that comes again has the same parts whatever it is called by then, while a no to one
 * thing about a block says nothing about the others.
 */
export function ideaOf(before: Shape, after: Shape): Part[] {
  return differences(before, after).flatMap((part) => {
    const [what, name = ""] = part.split(":");
    if (what === "order") return [{ in: name, order: idsIn(after, name as Region) }];
    if (what === "folded") return [{ folded: after.folded?.toSorted() ?? [] }];
    if (what === "look") return wordsOf(patchTo(before.look ?? {}, after.look ?? {}));

    const [was, is] = [placeOf(before, name), placeOf(after, name)];
    if (was && is && was.block.show === is.block.show) return changesOf(name, was, is);
    return [...(was ? shownBy(was.block).map(gone) : []), ...(is ? shownBy(is.block) : [])];
  });
}

/** What stands on a front before a change and is gone after it; null when nothing is. */
export function takenOff(before: Shape, after: Shape): Part[] | null {
  const gone: Part[] = [];
  const left = standingOn(after).map(textOf);
  for (const part of standingOn(before)) {
    // Two blocks can show the same, as the latest pages and all of them. Each that is left stands for one.
    const at = left.indexOf(textOf(part));
    if (at < 0) gone.push(part);
    else left.splice(at, 1);
  }
  return gone.length ? gone : null;
}

const standingOn = (shape: Shape): Part[] => [
  ...blocksOf(shape).flatMap(({ block }) => shownBy(block)),
  ...wordsOf(shape.look ?? {}),
];

/** Whether two ideas have something in common. */
export const overlap = (one: readonly Part[], other: readonly Part[]): boolean => !one.every(notIn(other));

/** What a block shows, whatever its name, and however much of it, in which order and with which fields. */
function shownBy(block: FrontBlock): Part[] {
  if (block.show === "facts") return factsIn(block).map(factOf);
  const { id, title, limit, sort, fields, ...shows } = inFull(block);
  return [shows];
}

function changesOf(id: string, was: Placed, is: Placed): Part[] {
  const { items, ...words } = patchTo(inFull(was.block), inFull(is.block));
  const [had, has] = [factsIn(was.block).map(factOf), factsIn(is.block).map(factOf)];
  // A fact is the same one in whatever block it stands.
  const facts = [...has.filter(notIn(had)), ...had.filter(notIn(has)).map(gone)];
  const others = [
    ...(was.region === is.region ? [] : [{ in: is.region }]),
    ...wordsOf(words),
    // The same facts in other words, or in another order.
    ...(items && !facts.length ? [{ items }] : []),
  ];
  return [...facts, ...others.map((part) => ({ block: id, ...part }))];
}

const gone = (part: Part): Part => ({ without: part });

const wordsOf = (words: object): Part[] => Object.entries(words).map(([word, value]) => ({ [word]: value }));

/** A block with what a list means where it says nothing. */
const inFull = (block: FrontBlock): Part =>
  block.show === "list" ? { as: "rows", where: {}, ...block } : { ...block };

/** What a fact says, whatever it is called: what it counts, where it leads, or else its name. */
const factOf = ({ of, take, where = {}, link, label, text }: Fact): Part =>
  of ? { of, take, where } : link ? { link } : { label: label ?? text };

function notIn(parts: readonly Part[]): (part: Part) => boolean {
  const texts = new Set(parts.map(textOf));
  return (part) => !texts.has(textOf(part));
}

/** The same for "todo" and ["todo"], for the same values in another order, and whatever an address has behind its path. */
const textOf = (part: Part): string =>
  written(
    JSON.parse(JSON.stringify(part), (word, it) => {
      if (word === "link") return String(it).replace(/[?#].*/, "");
      if (word !== "where" || !it) return it;
      return Object.fromEntries(Object.entries(it).map(([field, values]) => [field, [values].flat().toSorted()]));
    }),
  );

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
  // Another block can have got its id since.
  if (!items) return block && overlap(shownBy(block), shownBy(added.put as FrontBlock)) ? [{ take_out: id }] : [];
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
