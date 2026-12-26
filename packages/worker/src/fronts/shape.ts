import { type Fact, type FrontBlock, REGIONS, type Region, type Shape } from "@artifact/shared";

/**
 * A shape without what says nothing: regions without blocks, `folded` when no pane is, and an empty `look`.
 *
 * Every shape goes through this when it is read as well, since a newer version of the site can have written it in another
 * form. What is no list, no block or no look is left out here, and nobody else has to ask. Only a fact that is none stays,
 * as one that says nothing: its block is then one that cannot be shown (`isKnown`).
 */
export function tidy({ v, look, frame, folded }: Shape): Shape {
  const regions = REGIONS.map((region) => [region, blocksIn(frame?.[region])] as const);
  return {
    v,
    ...(isObject(look) && Object.keys(look).length ? { look } : {}),
    frame: Object.fromEntries(regions.filter(([, blocks]) => blocks.length)),
    ...(Array.isArray(folded) && folded.length ? { folded } : {}),
  };
}

const isObject = (value: unknown): value is object => !!value && typeof value === "object" && !Array.isArray(value);

const blocksIn = (region: readonly FrontBlock[] | undefined): FrontBlock[] =>
  (Array.isArray(region) ? (region as FrontBlock[]) : [])
    .filter((block) => isObject(block) && typeof block.id === "string" && typeof block.show === "string")
    .map((block) =>
      block.show === "facts" && Array.isArray(block.items)
        ? { ...block, items: block.items.map((fact) => (isObject(fact) ? fact : {})) }
        : block,
    );

/** A block and where it stands. */
export interface Placed {
  region: Region;
  block: FrontBlock;
}

/** All blocks of a shape, in the order in which they are read. */
export const blocksOf = (shape: Shape): Placed[] =>
  REGIONS.flatMap((region) => (shape.frame[region] ?? []).map((block) => ({ region, block })));

export const placeOf = (shape: Shape, id: string): Placed | undefined =>
  blocksOf(shape).find(({ block }) => block.id === id);

/** The facts of a block that shows some. */
export const factsIn = (block: FrontBlock | undefined): readonly Fact[] =>
  block?.show === "facts" && Array.isArray(block.items) ? block.items : [];

export const factsOn = (shape: Shape): Fact[] => blocksOf(shape).flatMap(({ block }) => factsIn(block));

/** Whether a block or a fact shows only what has certain labels. */
export const namesLabels = (shape: Shape): boolean =>
  blocksOf(shape)
    .flatMap(({ block }) => [block, ...factsIn(block)])
    .some((it) => "where" in it && it.where?.label !== undefined);

const linksIn = (facts: readonly Fact[]): URL[] =>
  facts.flatMap(({ link }) => (link && URL.canParse(link) ? [new URL(link)] : []));

/** The links among some facts that lead to a host to which nothing on a front leads. */
export function newPlaces(front: Shape, facts: readonly Fact[]): URL[] {
  const known = linksIn(factsOn(front)).map(({ host }) => host);
  return linksIn(facts).filter(({ host }) => !known.includes(host));
}

/**
 * The parts in which two shapes differ: `block:<id>` for what a block says and the region it stands in, `order:<region>`
 * for the order of the blocks that stand there in both, `folded` for the panes that are folded, `look` for its sign and
 * colour.
 *
 * Two changes that touch different parts do not meet, which is all that merging and taking back need to know.
 */
export function differences(one: Shape, other: Shape): string[] {
  const [before, after] = [blockTexts(one), blockTexts(other)];
  const ids = new Set([...after.keys(), ...before.keys()]);
  const orders = REGIONS.filter((region) => {
    const [was, is] = [idsIn(one, region), idsIn(other, region)];
    return was.filter((id) => is.includes(id)).join() !== is.filter((id) => was.includes(id)).join();
  });
  return [
    ...[...ids].filter((id) => before.get(id) !== after.get(id)).map((id) => `block:${id}`),
    ...orders.map((region) => `order:${region}`),
    ...(foldedIn(one) === foldedIn(other) ? [] : ["folded"]),
    ...(written(one.look ?? {}) === written(other.look ?? {}) ? [] : ["look"]),
  ];
}

const blockTexts = (shape: Shape): Map<string, string> =>
  new Map(blocksOf(shape).map(({ region, block }) => [block.id, region + written(block)]));

const foldedIn = (shape: Shape): string => written(shape.folded?.toSorted() ?? []);

export const idsIn = (shape: Shape, region: Region): string[] => (shape.frame[region] ?? []).map((block) => block.id);

/** Of the blocks that stand in both orders, those that moved among the others. */
export function movedIn(before: string[], after: string[]): string[] {
  const both = after.filter((id) => before.includes(id));
  const stayed = longestIn(
    before.filter((id) => both.includes(id)),
    both,
  );
  return both.filter((id) => !stayed.includes(id));
}

/** The longest order that two lists have in common. They are as short as a region. */
function longestIn([first, ...rest]: string[], other: string[]): string[] {
  if (first === undefined) return [];
  const without = longestIn(rest, other);
  const at = other.indexOf(first);
  const having = at < 0 ? [] : [first, ...longestIn(rest, other.slice(at + 1))];
  return having.length > without.length ? having : without;
}

/** A value as text that is the same whatever the order of its words. */
export function written(value: unknown): string {
  return JSON.stringify(value, (_, it: unknown) =>
    isObject(it) ? Object.fromEntries(Object.entries(it).toSorted(([a], [b]) => (a < b ? -1 : 1))) : it,
  );
}
