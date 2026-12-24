import { type FrontBlock, REGIONS, type Region, type Shape } from "@artifact/shared";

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

/** The addresses outside this site that a shape leads to. */
export const linksOf = (shape: Shape): URL[] =>
  blocksOf(shape).flatMap(({ block }) =>
    block.show === "facts" ? block.items.flatMap((fact) => (fact.link ? [new URL(fact.link)] : [])) : [],
  );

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

/** A value as text that is the same whatever the order of its words. */
export function written(value: unknown): string {
  return JSON.stringify(value, (_, it: unknown) =>
    it && typeof it === "object" && !Array.isArray(it)
      ? Object.fromEntries(Object.entries(it).toSorted(([a], [b]) => (a < b ? -1 : 1)))
      : it,
  );
}
